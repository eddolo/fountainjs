import { Fragment, useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  addTableColumn,
  insertDefinitionList,
  appendDefinitionPair,
  deleteDefinitionList,
  addTableRow,
  deleteTableColumn,
  deleteTableRow,
  deleteTable,
  getActiveTableCell,
  getActiveImage,
  insertBlock,
  insertHardBreak,
  insertImage,
  insertInlineImage,
  insertTable,
  indentListItem,
  isInsideNode,
  isMarkActive,
  countTextMatches,
  outdentListItem,
  replaceAllText,
  selectNextMatch,
  setBlockType,
  setMark,
  setTextAlignment,
  setNodeAttributes,
  setImageAlignment,
  setImageAttributes,
  deleteImage,
  mergeTableCells,
  resizeTableColumn,
  selectNode,
  selectTableColumn,
  selectTableRow,
  splitTableCell,
  toggleTableHeaderCell,
  toggleTableHeaderColumn,
  toggleTableHeaderRow,
  toggleMark,
  toggleQuote,
  toggleList,
  unsetMark,
  type Editor,
  CellSelection,
  NodeSelection,
} from '../core';
import { getClipboardHistoryState, openClipboardHistory } from '../extensions/clipboard-history';
import { getActiveInlineDirection, setInlineDirection } from '../extensions/inline-direction';
import { canRedo, canUndo, historyPlugin, redo, undo } from '../extensions/plugins/history';
import { editLink, getActiveLink, removeLink } from '../extensions/link-behavior';
import {
  deleteMedia,
  getActiveMedia,
  insertAudio,
  insertEmbed,
  insertFileAttachment,
  insertVideo,
  setEmbed,
  setMediaAttributes,
  type MediaAlignment,
  type MediaPreload,
} from '../extensions/media';
import {
  CODE_BLOCK_LANGUAGES,
  getActiveCodeBlock,
  setCodeBlockLanguage,
  toggleCodeBlockLineNumbers,
} from '../extensions/plugins/syntax-highlight';
import {
  startAssetUpload,
  startImageUpload,
  type AssetUploadHandler,
  type AssetUploadKind,
  type AssetUploadSnapshot,
  type AssetUploadTask,
  type ImageUploadHandler,
  type ImageUploadSnapshot,
  type ImageUploadTask,
} from '../view/media';
import {
  getActiveTextStyle,
  setBackgroundColor,
  setFontFamily,
  setFontSize,
  setLineHeight,
  setLetterSpacing,
  setTextColor,
  unsetBackgroundColor,
  unsetFontFamily,
  unsetFontSize,
  unsetLineHeight,
  unsetLetterSpacing,
} from '../text-style';
import { useFountainState } from './useFountain';
import { tableRowRepeats } from '../core/table-layout';
import { getNodeAtPath } from '../core/transaction/path';
import { addTableColumnOnSide, getRenderedTableDirection, observeTableDirectionRoots } from '../view/table-direction';
import { ClipboardHistoryMenu } from './ClipboardHistoryMenu';
import type { ToolbarMessage } from '../locales/he';
import { toolbarMessages, type FountainToolbarTranslate } from './toolbar-messages';
export type { FountainToolbarTranslate } from './toolbar-messages';
import {
  FountainToolbarButton,
  FountainToolbarGroup,
  FountainToolbarIcon,
  FountainToolbarRoot,
  defaultFountainToolbarGroups,
  type FountainToolbarActionId,
  type FountainToolbarGroupId,
} from './FountainToolbarPrimitives';

export interface FountainToolbarActionRenderContext {
  readonly actionId: FountainToolbarActionId;
  readonly label: string;
  readonly defaultControl: ReactNode;
  readonly editor: Editor;
}

export interface FountainToolbarProps {
  editor: Editor | null;
  className?: string;
  extraActions?: ReactNode;
  imageUpload?: ImageUploadHandler;
  assetUpload?: AssetUploadHandler;
  onError?: (error: unknown) => void;
  toolbarLabel?: string;
  /** Translate the supplied English text and optionally use its named interpolation values. */
  translate?: FountainToolbarTranslate;
  /** Language and direction of the toolbar UI. Document reading direction is independent. */
  lang?: string;
  dir?: 'ltr' | 'rtl';
  groups?: readonly FountainToolbarGroupId[];
  /** Uses one contextual, labelled menu by default; choose expanded for the complete icon row. */
  tableControls?: 'menu' | 'expanded';
  /** Moves listed actions to the front of each group in the supplied order. List every action for an exact order. */
  actionOrder?: Readonly<Partial<Record<FountainToolbarGroupId, readonly FountainToolbarActionId[]>>>;
  hiddenActions?: readonly FountainToolbarActionId[];
  groupLabels?: Readonly<Partial<Record<FountainToolbarGroupId, string>>>;
  actionLabels?: Readonly<Partial<Record<FountainToolbarActionId, string>>>;
  actionIcons?: Readonly<Partial<Record<FountainToolbarActionId, ReactNode>>>;
  renderAction?: (context: FountainToolbarActionRenderContext) => ReactNode;
}

type ToolbarPanel = 'link' | 'image' | 'media' | 'search' | 'code' | 'insert-table' | 'table' | 'text-style' | 'highlight';
const actionPanel: Partial<Record<FountainToolbarActionId, ToolbarPanel>> = {
  link: 'link', image: 'image', media: 'media', search: 'search', 'code-block': 'code',
  'insert-table': 'insert-table', 'table-menu': 'table', 'column-width': 'table',
  'text-style': 'text-style', highlight: 'highlight',
};
const panelLabels: Record<ToolbarPanel, ToolbarMessage> = {
  link: 'Link settings', image: 'Image settings', media: 'Media settings', search: 'Find and replace',
  code: 'Code settings', 'insert-table': 'Insert table', table: 'Table options',
  'text-style': 'Text styles', highlight: 'Highlight settings',
};

export function FountainToolbar({
  editor,
  className,
  extraActions,
  imageUpload,
  assetUpload,
  onError,
  toolbarLabel,
  translate,
  lang,
  dir,
  groups = defaultFountainToolbarGroups,
  tableControls = 'menu',
  actionOrder = {},
  hiddenActions = [],
  groupLabels = {},
  actionLabels = {},
  actionIcons = {},
  renderAction,
}: FountainToolbarProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const assetInput = useRef<HTMLInputElement>(null);
  const wrapper = useRef<HTMLDivElement>(null);
  const uploadPanel = useRef<'image' | 'media' | null>(null);
  const panelTrigger = useRef<HTMLButtonElement | null>(null);
  const panelId = useId();
  const languageListId = useId();
  const fontFamilyListId = useId();
  const state = useFountainState(editor);
  const [panel, setPanel] = useState<ToolbarPanel | null>(null);
  const [, refreshTableViews] = useState(0);
  useEffect(() => editor && panel === 'table' ? observeTableDirectionRoots(editor, () => refreshTableViews(value => value + 1)) : undefined, [editor, panel]);
  const t = toolbarMessages(translate);
  const uploadMessage = ({ status, fileName, progress, error }: ImageUploadSnapshot) => {
    switch (status) {
      case 'uploading': return t('Uploading {fileName}: {percent}%', { fileName, percent: Math.round(progress * 100) });
      case 'succeeded': return t('{fileName} inserted', { fileName });
      case 'cancelled': return t('{fileName} cancelled', { fileName });
      case 'failed': return t('Upload failed: {error}', { error: error instanceof Error ? error.message : t('Unknown error') });
    }
  };
  const panelProps = (name: ToolbarPanel) => ({ id: `${panelId}-${name}`, 'aria-label': t(panelLabels[name]) });
  const closePanel = () => {
    uploadPanel.current = null;
    setPanel(null);
    const trigger = panelTrigger.current;
    if (trigger?.isConnected && !trigger.disabled) trigger.focus();
    else wrapper.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
  };
  useEffect(() => {
    if (panel !== uploadPanel.current) uploadPanel.current = null;
    if (!panel) return;
    const form = wrapper.current?.querySelector<HTMLFormElement>(`form[id="${panelId}-${panel}"]`);
    form?.querySelector<HTMLElement>(':is(input:not([type="hidden"]),select,textarea,button):not(:disabled)')?.focus();
  }, [panel, panelId, editor]);
  const [url, setURL] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkText, setLinkText] = useState('');
  const [linkTarget, setLinkTarget] = useState<'_blank' | '_self'>('_blank');
  const [alt, setAlt] = useState('');
  const [imageTitle, setImageTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [imageWidth, setImageWidth] = useState('100%');
  const [imageHeight, setImageHeight] = useState('auto');
  const [imageAlign, setImageAlign] = useState<'left' | 'center' | 'right'>('center');
  const [imagePlacement, setImagePlacement] = useState<'block' | 'inline'>('block');
  const [imageSrcset, setImageSrcset] = useState('');
  const [imageSizes, setImageSizes] = useState('');
  const [imageTask, setImageTask] = useState<ImageUploadTask | null>(null);
  const imageTaskRef = useRef<ImageUploadTask | null>(null);
  const [uploadSnapshot, setUploadSnapshot] = useState<ImageUploadSnapshot | null>(null);
  const [mediaKind, setMediaKind] = useState<AssetUploadKind | 'embed'>('audio');
  const [mediaURL, setMediaURL] = useState('');
  const [mediaTitle, setMediaTitle] = useState('');
  const [mediaCaption, setMediaCaption] = useState('');
  const [mediaPoster, setMediaPoster] = useState('');
  const [mediaWidth, setMediaWidth] = useState('100%');
  const [mediaHeight, setMediaHeight] = useState('auto');
  const [mediaAlign, setMediaAlign] = useState<MediaAlignment>('center');
  const [mediaControls, setMediaControls] = useState(true);
  const [mediaAutoplay, setMediaAutoplay] = useState(false);
  const [mediaLoop, setMediaLoop] = useState(false);
  const [mediaMuted, setMediaMuted] = useState(false);
  const [mediaPreload, setMediaPreload] = useState<MediaPreload>('metadata');
  const [mediaPlaysInline, setMediaPlaysInline] = useState(true);
  const [mediaMimeType, setMediaMimeType] = useState('');
  const [mediaFileName, setMediaFileName] = useState('');
  const [mediaDownloadName, setMediaDownloadName] = useState('');
  const [assetTask, setAssetTask] = useState<AssetUploadTask | null>(null);
  const assetTaskRef = useRef<AssetUploadTask | null>(null);
  const [assetSnapshot, setAssetSnapshot] = useState<AssetUploadSnapshot | null>(null);
  const [query, setQuery] = useState('');
  const [replacement, setReplacement] = useState('');
  const [codeLanguage, setCodeLanguage] = useState('text');
  const [tableRows, setTableRows] = useState('3');
  const [tableColumns, setTableColumns] = useState('3');
  const [tableWidth, setTableWidth] = useState('120');
  const [fontFamilyValue, setFontFamilyValue] = useState('');
  const [fontSizeValue, setFontSizeValue] = useState('');
  const [lineHeightValue, setLineHeightValue] = useState('');
  const [letterSpacingValue, setLetterSpacingValue] = useState('');
  const [styleColor, setStyleColor] = useState('#171923');
  const [styleBackground, setStyleBackground] = useState('#fff3a3');
  const [highlightColor, setHighlightColor] = useState('#fff3a3');
  const [textStyleError, setTextStyleError] = useState<ToolbarMessage | ''>('');
  useEffect(() => {
    if (!imageTask) return;
    return imageTask.subscribe(setUploadSnapshot);
  }, [imageTask]);
  useEffect(() => {
    if (!assetTask) return;
    return assetTask.subscribe(setAssetSnapshot);
  }, [assetTask]);
  useEffect(() => () => {
    imageTaskRef.current?.cancel();
    assetTaskRef.current?.cancel();
  }, []);
  const activeImage = editor ? getActiveImage(editor) : null;
  const imageNode = activeImage?.node;
  const inlineImage = activeImage?.inline;
  const imageSource = String(imageNode?.attrs.src ?? '');
  const embedded = /^data:image\//i.test(imageSource);
  const imageURLLabel = t(embedded ? 'Replacement URL (optional)' : 'Image URL');
  // File replacement leaves the panel open. A later Save must use the new
  // source, including when the author selects another image in the meantime.
  useEffect(() => {
    if (panel !== 'image') return;
    const attrs = imageNode?.attrs;
    setURL(embedded ? '' : imageSource);
    setAlt(String(attrs?.alt ?? ''));
    setImageTitle(String(attrs?.title ?? ''));
    setCaption(String(attrs?.caption ?? ''));
    setImageWidth(String(attrs?.width ?? '100%'));
    setImageHeight(String(attrs?.height ?? 'auto'));
    setImageAlign((attrs?.align as 'left' | 'center' | 'right' | undefined) ?? 'center');
    setImagePlacement(inlineImage ? 'inline' : 'block');
    setImageSrcset(String(attrs?.srcset ?? ''));
    setImageSizes(String(attrs?.sizes ?? ''));
  }, [panel, imageNode, inlineImage, embedded, imageSource]);
  const activeMedia = editor ? getActiveMedia(editor) : null;
  const mediaNode = activeMedia?.node;
  const mediaType = activeMedia?.kind;
  useEffect(() => {
    if (panel !== 'media') return;
    const attrs = mediaNode?.attrs;
    const kind = mediaType === 'file_attachment' ? 'file' : mediaType ?? 'audio';
    setMediaKind(kind);
    setMediaURL(String(attrs?.src ?? ''));
    setMediaTitle(String(attrs?.title ?? ''));
    setMediaCaption(String(attrs?.caption ?? attrs?.description ?? ''));
    setMediaPoster(String(attrs?.poster ?? ''));
    setMediaWidth(String(attrs?.width ?? '100%'));
    setMediaHeight(String(attrs?.height ?? (kind === 'embed' ? '360px' : 'auto')));
    setMediaAlign((attrs?.align as MediaAlignment | undefined) ?? 'center');
    setMediaControls(attrs?.controls !== false);
    setMediaAutoplay(attrs?.autoplay === true);
    setMediaLoop(attrs?.loop === true);
    setMediaMuted(attrs?.muted === true);
    setMediaPreload((attrs?.preload as MediaPreload | undefined) ?? 'metadata');
    setMediaPlaysInline(attrs?.playsInline !== false);
    setMediaMimeType(String(attrs?.mimeType ?? ''));
    setMediaFileName(String(attrs?.name ?? ''));
    setMediaDownloadName(String(attrs?.downloadName ?? ''));
  }, [panel, mediaNode, mediaType]);
  if (!editor) return null;
  const mark = (name: string) => () => toggleMark(editor, name);
  const activeLink = getActiveLink(editor);
  const activeCodeBlock = getActiveCodeBlock(editor);
  const activeCodeNode = activeCodeBlock ? getNodeAtPath(editor.state.doc, activeCodeBlock.path) : undefined;
  const activeTable = getActiveTableCell(editor);
  const tableDirection = panel === 'table' && activeTable ? getRenderedTableDirection(editor) : undefined;
  const activeRow = activeTable?.table.child(activeTable.cell.row);
  const rowRepeats = activeRow ? tableRowRepeats(activeRow) : false;
  const toggleRowRepetition = () => {
    if (!editor.editable || !activeTable || !activeRow?.type.spec.attrs?.repeatHeader) return;
    editor.dispatch(editor.state.createTransaction().setNodeAttrs([...activeTable.tablePath, activeTable.cell.row],
      { ...activeRow.attrs, repeatHeader: !rowRepeats }));
  };
  const selection = editor.state.selection;
  const wholeTable = selection instanceof NodeSelection && selection.nodeType === 'table' ? selection.nodePath : null;
  const tableSelected = Boolean(activeTable || wholeTable);
  const selectWholeTable = () => {
    if (activeTable && selectNode(editor, activeTable.tablePath) && panel === 'table') closePanel();
  };
  const alignment = wholeTable ? getNodeAtPath(editor.state.doc, wholeTable).attrs.placement : activeImage?.node.attrs.align;
  const clipboardHistory = getClipboardHistoryState(editor);
  const activeTextStyle = getActiveTextStyle(editor);

  const toggleTextStylePanel = () => {
    if (panel === 'text-style') {
      closePanel();
      return;
    }
    setFontFamilyValue(activeTextStyle.fontFamily ?? '');
    setFontSizeValue(activeTextStyle.fontSize ?? '');
    setLineHeightValue(activeTextStyle.lineHeight ?? '');
    setLetterSpacingValue(activeTextStyle.letterSpacing ?? '');
    setStyleColor(activeTextStyle.color ?? '#171923');
    setStyleBackground(activeTextStyle.backgroundColor ?? '#fff3a3');
    setTextStyleError('');
    setPanel('text-style');
  };

  const applyTextStyle = (label: ToolbarMessage, apply: () => boolean) => {
    if (apply()) setTextStyleError('');
    else setTextStyleError(label);
  };

  const toggleLinkPanel = () => {
    if (panel === 'link') {
      closePanel();
      return;
    }
    setURL(activeLink?.href ?? '');
    setLinkTitle(activeLink?.title ?? '');
    setLinkText(activeLink?.text ?? '');
    setLinkTarget(activeLink?.target ?? '_blank');
    setPanel('link');
  };

  const submitLink = (event: FormEvent) => {
    event.preventDefault();
    if (editLink(editor, url, { title: linkTitle, target: linkTarget, text: linkText })) {
      setURL('');
      setLinkTitle('');
      setLinkText('');
      setLinkTarget('_blank');
      closePanel();
    }
  };

  const submitImage = (event: FormEvent) => {
    event.preventDefault();
    const src = embedded && !url.trim() ? imageSource : url;
    const replacing = activeImage && src.trim() !== imageSource;
    const attrs = {
      src,
      alt,
      title: imageTitle,
      caption,
      width: imageWidth,
      height: imageHeight,
      align: imageAlign,
      srcset: replacing && imageSrcset === imageNode?.attrs.srcset ? '' : imageSrcset,
      sizes: replacing && imageSizes === imageNode?.attrs.sizes ? '' : imageSizes,
    };
    const accepted = activeImage
      ? setImageAttributes(editor, attrs)
      : imagePlacement === 'inline'
        ? insertInlineImage(editor, attrs)
        : insertImage(editor, attrs);
    if (accepted) {
      setURL('');
      setAlt('');
      setImageTitle('');
      setCaption('');
      closePanel();
    }
  };

  const toggleImagePanel = () => {
    if (panel === 'image') {
      closePanel();
      return;
    }
    setPanel('image');
  };

  const toggleCodePanel = () => {
    if (panel === 'code') {
      closePanel();
      return;
    }
    if (activeCodeBlock) {
      setCodeLanguage(activeCodeBlock.language);
      setPanel('code');
      return;
    }
    if (insertBlock(editor, 'code_block', { language: 'text', lineNumbers: true })) {
      setCodeLanguage('text');
      setPanel('code');
    }
  };

  const submitCodeLanguage = (event: FormEvent) => {
    event.preventDefault();
    if (setCodeBlockLanguage(editor, codeLanguage)) closePanel();
  };

  const chooseImage = async (file?: File) => {
    if (!file) return;
    try {
      imageTaskRef.current?.cancel();
      const fields = {
        alt, title: imageTitle, caption, width: imageWidth, height: imageHeight,
        align: imageAlign, srcset: imageSrcset, sizes: imageSizes,
      };
      // A direct toolbar replacement has no form edits. An open form may
      // contain deliberate changes, including a cleared alt or title.
      const changes = panel !== 'image' ? {} : activeImage ? Object.fromEntries(
        Object.entries(fields).filter(([key, value]) => value !== activeImage.node.attrs[key]),
      ) : { ...fields, alt: alt || undefined };
      uploadPanel.current = 'image';
      const task = startImageUpload(editor, file, {
        shouldSelectInserted: () => uploadPanel.current === 'image',
        ...changes,
        upload: imageUpload,
        replacePath: activeImage?.path,
        placement: panel === 'image' && !activeImage ? imagePlacement : undefined,
      });
      imageTaskRef.current = task;
      setImageTask(task);
      setPanel('image');
      void task.completion.catch((error) => onError?.(error));
    } catch (error) { onError?.(error); }
    if (fileInput.current) fileInput.current.value = '';
  };

  const toggleMediaPanel = () => {
    if (panel === 'media') closePanel();
    else setPanel('media');
  };

  const submitMedia = (event: FormEvent) => {
    event.preventDefault();
    const playback = {
      src: mediaURL,
      title: mediaTitle,
      caption: mediaCaption,
      controls: mediaControls,
      autoplay: mediaAutoplay,
      loop: mediaLoop,
      muted: mediaMuted,
      preload: mediaPreload,
    };
    const accepted = activeMedia
      ? activeMedia.kind === 'embed'
        ? setEmbed(editor, mediaURL, {
          title: mediaTitle,
          caption: mediaCaption,
          width: mediaWidth,
          height: mediaHeight,
          align: mediaAlign,
        })
        : setMediaAttributes(editor, activeMedia.kind === 'file_attachment' ? {
          src: mediaURL,
          name: mediaFileName,
          mimeType: mediaMimeType,
          description: mediaCaption,
          downloadName: mediaDownloadName,
        } : activeMedia.kind === 'video' ? {
          ...playback,
          poster: mediaPoster,
          width: mediaWidth,
          height: mediaHeight,
          align: mediaAlign,
          playsInline: mediaPlaysInline,
        } : playback)
      : mediaKind === 'embed'
        ? insertEmbed(editor, mediaURL, {
          title: mediaTitle,
          caption: mediaCaption,
          width: mediaWidth,
          height: mediaHeight,
          align: mediaAlign,
        })
        : mediaKind === 'file'
          ? insertFileAttachment(editor, {
            src: mediaURL,
            name: mediaFileName,
            mimeType: mediaMimeType,
            description: mediaCaption,
            downloadName: mediaDownloadName,
          })
          : mediaKind === 'video'
            ? insertVideo(editor, {
              ...playback,
              poster: mediaPoster,
              width: mediaWidth,
              height: mediaHeight,
              align: mediaAlign,
              playsInline: mediaPlaysInline,
            })
            : insertAudio(editor, playback);
    if (accepted) closePanel();
  };

  const chooseAsset = (file?: File) => {
    if (!file || !assetUpload) return;
    try {
      assetTaskRef.current?.cancel();
      const draft = activeMedia?.kind === 'file_attachment' ? {
        name: mediaFileName || file.name,
        mimeType: mediaMimeType || file.type,
        description: mediaCaption,
        downloadName: mediaDownloadName || file.name,
      } : activeMedia?.kind === 'video' ? {
        title: mediaTitle,
        caption: mediaCaption,
        poster: mediaPoster,
        width: mediaWidth,
        height: mediaHeight,
        align: mediaAlign,
        controls: mediaControls,
        autoplay: mediaAutoplay,
        loop: mediaLoop,
        muted: mediaMuted,
        preload: mediaPreload,
        playsInline: mediaPlaysInline,
      } : activeMedia?.kind === 'audio' ? {
        title: mediaTitle,
        caption: mediaCaption,
        controls: mediaControls,
        autoplay: mediaAutoplay,
        loop: mediaLoop,
        muted: mediaMuted,
        preload: mediaPreload,
      } : undefined;
      uploadPanel.current = 'media';
      const task = startAssetUpload(editor, file, {
        shouldSelectInserted: () => uploadPanel.current === 'media',
        upload: assetUpload,
        replacePath: activeMedia && activeMedia.kind !== 'embed' ? activeMedia.path : undefined,
        attributes: activeMedia && panel === 'media' && draft
          ? Object.fromEntries(Object.entries(draft).filter(([key, value]) => value !== activeMedia.node.attrs[key]))
          : undefined,
      });
      assetTaskRef.current = task;
      setAssetTask(task);
      setMediaKind(task.kind);
      setPanel('media');
      void task.completion.catch((error) => onError?.(error));
    } catch (error) { onError?.(error); }
    if (assetInput.current) assetInput.current.value = '';
  };

  const hidden = new Set(hiddenActions);
  const customize = (actionId: FountainToolbarActionId, label: string, defaultControl: ReactNode): ReactNode => {
    if (hidden.has(actionId)) return null;
    return renderAction ? renderAction({ actionId, label, defaultControl, editor }) : defaultControl;
  };
  const tool = (
    actionId: FountainToolbarActionId,
    defaultLabel: ToolbarMessage,
    onAction: () => void,
    options: { active?: boolean; disabled?: boolean } = {},
  ): ReactNode => {
    const label = actionLabels[actionId] ?? t(defaultLabel);
    const icon = Object.prototype.hasOwnProperty.call(actionIcons, actionId)
      ? actionIcons[actionId]
      : <FountainToolbarIcon name={actionId} />;
    return customize(actionId, label, <FountainToolbarButton
      actionId={actionId}
      label={label}
      icon={icon}
      active={options.active}
      disabled={options.disabled}
      aria-expanded={actionPanel[actionId] ? panel === actionPanel[actionId] : undefined}
      aria-controls={actionPanel[actionId] ? `${panelId}-${actionPanel[actionId]}` : undefined}
      onAction={() => {
        if (actionPanel[actionId]) panelTrigger.current = wrapper.current?.querySelector<HTMLButtonElement>(`button[data-fountain-toolbar-action="${actionId}"]`) ?? null;
        onAction();
      }}
    />);
  };
  const menuTool = (
    actionId: FountainToolbarActionId,
    defaultLabel: ToolbarMessage,
    onAction: () => void,
    options: { disabled?: boolean; danger?: boolean; active?: boolean } = {},
  ): ReactNode => {
    const label = actionLabels[actionId] ?? t(defaultLabel);
    return customize(actionId, label, <FountainToolbarButton
      actionId={actionId}
      label={label}
      icon={<span>{label}</span>}
      className={options.danger ? 'is-danger' : undefined}
      disabled={options.disabled}
      active={options.active}
      onAction={onAction}
    />);
  };
  const colorLabel = actionLabels['text-color'] ?? t('Text color');
  const colorControl = customize('text-color', colorLabel, <label
    className="fountain-toolbar__color"
    title={colorLabel}
    data-fountain-toolbar-action="text-color"
  >
    {Object.prototype.hasOwnProperty.call(actionIcons, 'text-color')
      ? actionIcons['text-color']
      : <FountainToolbarIcon name="text-color" />}
    <input aria-label={colorLabel} type="color" defaultValue="#171923" onChange={(event) => setMark(editor, 'text_color', { color: event.target.value })} />
  </label>);
  const defaultGroupLabels: Readonly<Record<FountainToolbarGroupId, ToolbarMessage>> = {
    history: 'History and search',
    'block-types': 'Block types',
    marks: 'Text formatting',
    alignment: 'Alignment',
    insert: 'Insert rich content',
    table: 'Edit table',
  };
  type ToolbarEntry = readonly [FountainToolbarActionId, ReactNode];
  const entry = (actionId: FountainToolbarActionId, control: ReactNode): ToolbarEntry => [actionId, control];
  const tableEntry = (id: FountainToolbarActionId, label: ToolbarMessage, action: () => void, disabled = !activeTable) =>
    entry(id, tool(id, label, action, { disabled }));
  const toolbarGroup = (groupId: FountainToolbarGroupId, entries: readonly ToolbarEntry[]) => {
    const requested = actionOrder[groupId] ?? [];
    const byId = new Map(entries);
    const orderedIds = [...new Set([...requested, ...entries.map(([actionId]) => actionId)])];
    return <FountainToolbarGroup
      key={groupId}
      label={groupLabels[groupId] ?? t(defaultGroupLabels[groupId])}
      data-fountain-toolbar-group={groupId}
    >
      {orderedIds.map((actionId) => byId.has(actionId)
        ? <Fragment key={actionId}>{byId.get(actionId)}</Fragment>
        : null)}
    </FountainToolbarGroup>;
  };
  const groupRenderers: Readonly<Record<FountainToolbarGroupId, () => ReactNode>> = {
    history: () => toolbarGroup('history', [
      entry('undo', tool('undo', 'Undo', () => undo(editor), { disabled: !canUndo(editor) })),
      entry('redo', tool('redo', 'Redo', () => redo(editor), { disabled: !canRedo(editor) })),
      entry('search', tool('search', 'Find and replace', () => setPanel(panel === 'search' ? null : 'search'))),
      entry('clipboard-history', clipboardHistory && tool('clipboard-history', 'Clipboard history (Ctrl/Command+Alt+V)', () => openClipboardHistory(editor), { active: clipboardHistory.open })),
    ]),
    'block-types': () => toolbarGroup('block-types', [
      entry('paragraph', tool('paragraph', 'Paragraph', () => setBlockType(editor, 'paragraph'))),
      entry('heading-1', tool('heading-1', 'H1 — Heading 1', () => setBlockType(editor, 'heading', { level: 1 }))),
      entry('heading-2', tool('heading-2', 'H2 — Heading 2', () => setBlockType(editor, 'heading', { level: 2 }))),
      entry('heading-3', tool('heading-3', 'H3 — Heading 3', () => setBlockType(editor, 'heading', { level: 3 }))),
    ]),
    marks: () => toolbarGroup('marks', [
      entry('bold', tool('bold', 'Bold', mark('strong'), { active: isMarkActive(editor, 'strong') })),
      entry('italic', tool('italic', 'Italic', mark('em'), { active: isMarkActive(editor, 'em') })),
      entry('underline', tool('underline', 'Underline', mark('underline'), { active: isMarkActive(editor, 'underline') })),
      entry('strike', tool('strike', 'Strikethrough', mark('strike'), { active: isMarkActive(editor, 'strike') })),
      entry('inline-code', tool('inline-code', 'Inline code', mark('code'), { active: isMarkActive(editor, 'code') })),
      entry('highlight', tool('highlight', 'Highlight text and choose colour', () => setPanel(panel === 'highlight' ? null : 'highlight'), {
        active: panel === 'highlight' || isMarkActive(editor, 'highlight'),
      })),
      entry('subscript', tool('subscript', '2 — Subscript', mark('subscript'), { active: isMarkActive(editor, 'subscript') })),
      entry('superscript', tool('superscript', '2 — Superscript', mark('superscript'), { active: isMarkActive(editor, 'superscript') })),
      entry('link', tool('link', 'Add or edit link', toggleLinkPanel, { active: Boolean(activeLink) || isMarkActive(editor, 'link') })),
      entry('unlink', tool('unlink', 'Remove link', () => removeLink(editor), { disabled: !activeLink && !isMarkActive(editor, 'link') })),
      entry('text-color', colorControl),
      entry('clear-text-color', tool('clear-text-color', 'Remove text color', () => unsetMark(editor, 'text_color'), { disabled: !isMarkActive(editor, 'text_color') })),
      entry('text-style', tool('text-style', 'A — Text styles', toggleTextStylePanel, {
        active: panel === 'text-style' || Boolean(activeTextStyle.color || activeTextStyle.backgroundColor || activeTextStyle.fontFamily || activeTextStyle.fontSize || activeTextStyle.lineHeight || activeTextStyle.letterSpacing),
      })),
    ]),
    alignment: () => toolbarGroup('alignment', [
      ...(['left', 'center', 'right'] as const).map(side => {
        const id = `align-${side}` as const;
        return entry(id, tool(id, `Align ${side}`, () => wholeTable
          ? setNodeAttributes(editor, wholeTable, { placement: side, indentTwips: undefined })
          : activeImage ? setImageAlignment(editor, side) : setTextAlignment(editor, side),
        { active: alignment === side }));
      }),
      entry('justify', tool('justify', 'Justify', () => setTextAlignment(editor, 'justify'), { disabled: !!wholeTable })),
    ]),
    insert: () => toolbarGroup('insert', [
      entry('definition-list', editor.state.schema.nodes.definition_list && tool('definition-list', 'Insert definition list', () => insertDefinitionList(editor))),
      entry('append-definition', isInsideNode(editor, 'definition_list') && tool('append-definition', 'Add term and description', () => appendDefinitionPair(editor))),
      entry('delete-definition-list', isInsideNode(editor, 'definition_list') && tool('delete-definition-list', 'Delete definition list', () => deleteDefinitionList(editor))),
      entry('quote', tool('quote', isInsideNode(editor, 'blockquote') ? 'Remove quote' : 'Quote selected blocks', () => toggleQuote(editor), { active: isInsideNode(editor, 'blockquote') })),
      entry('bullet-list', tool('bullet-list', 'Bullet list', () => toggleList(editor, 'bullet'), { active: isInsideNode(editor, 'bullet_list') })),
      entry('ordered-list', tool('ordered-list', '123 — Numbered list', () => toggleList(editor, 'ordered'), { active: isInsideNode(editor, 'ordered_list') })),
      entry('task-list', tool('task-list', 'Task list', () => toggleList(editor, 'task'), { active: isInsideNode(editor, 'task_list') })),
      entry('outdent-list', tool('outdent-list', 'Lift list item', () => outdentListItem(editor), { disabled: !isInsideNode(editor, 'list_item') && !isInsideNode(editor, 'task_item') })),
      entry('indent-list', tool('indent-list', 'Indent list item', () => indentListItem(editor), { disabled: !isInsideNode(editor, 'list_item') && !isInsideNode(editor, 'task_item') })),
      entry('code-block', tool('code-block', 'Code block and language', toggleCodePanel, { active: Boolean(activeCodeBlock) })),
      entry('insert-table', tool('insert-table', 'Insert table', () => setPanel(panel === 'insert-table' ? null : 'insert-table'), { active: panel === 'insert-table' })),
      entry('image', tool('image', activeImage ? 'Edit selected image' : 'Insert image from URL', toggleImagePanel, { active: Boolean(activeImage) })),
      entry('upload-image', tool('upload-image', activeImage ? 'Replace selected image' : 'Upload image', () => fileInput.current?.click())),
      entry('media', editor.state.schema.nodes.audio && tool('media', activeMedia ? 'Edit selected media' : 'Insert audio, video, file, or embed', () => toggleMediaPanel(), { active: Boolean(activeMedia) })),
      entry('upload-asset', editor.state.schema.nodes.audio && tool('upload-asset', assetUpload ? (activeMedia && activeMedia.kind !== 'embed' ? 'Replace selected media file' : 'Upload audio, video, or file') : 'Configure assetUpload to upload files', () => assetInput.current?.click(), { disabled: !assetUpload || activeMedia?.kind === 'embed' })),
      entry('divider', tool('divider', 'Divider', () => insertBlock(editor, 'horizontal_rule'))),
      entry('hard-break', tool('hard-break', 'Line break', () => insertHardBreak(editor))),
    ]),
    table: () => tableControls === 'expanded' ? toolbarGroup('table', [
      tableEntry('add-table-row', 'Add table row', () => addTableRow(editor), !isInsideNode(editor, 'table')),
      tableEntry('delete-table-row', 'Delete table row', () => deleteTableRow(editor), !isInsideNode(editor, 'table')),
      tableEntry('add-table-column', 'Add table column', () => addTableColumn(editor), !isInsideNode(editor, 'table')),
      tableEntry('delete-table-column', 'Delete table column', () => deleteTableColumn(editor), !isInsideNode(editor, 'table')),
      tableEntry('delete-table', 'Delete entire table', () => deleteTable(editor), !tableSelected),
      tableEntry('merge-cells', 'Merge selected table cells', () => mergeTableCells(editor), !(editor.state.selection instanceof CellSelection) || editor.state.selection.cellPaths.length < 2),
      tableEntry('split-cell', 'Split merged table cell', () => splitTableCell(editor), !activeTable || (activeTable.cell.colspan === 1 && activeTable.cell.rowspan === 1)),
      tableEntry('toggle-header-row', 'Toggle header row', () => toggleTableHeaderRow(editor)),
      entry('toggle-row-repeat-header', tool('toggle-row-repeat-header', 'Repeat row on pages', toggleRowRepetition, { disabled: !activeRow?.type.spec.attrs?.repeatHeader, active: rowRepeats })),
      tableEntry('toggle-header-column', 'Toggle header column', () => toggleTableHeaderColumn(editor)),
      tableEntry('toggle-header-cell', 'Toggle header cell', () => toggleTableHeaderCell(editor)),
      tableEntry('select-table', 'Select whole table', selectWholeTable),
      tableEntry('select-row', 'Select table row', () => selectTableRow(editor)),
      tableEntry('select-column', 'Select table column', () => selectTableColumn(editor)),
      entry('column-width', tool('column-width', 'Set table column width', () => {
        const width = activeTable?.map.columnWidth(activeTable.cell.column) ?? 120;
        setTableWidth(String(width));
        setPanel(panel === 'table' ? null : 'table');
      }, { disabled: !activeTable })),
    ]) : tableSelected ? toolbarGroup('table', [
      entry('table-menu', tool('table-menu', 'Table options', () => {
        const width = activeTable?.map.columnWidth(activeTable.cell.column) ?? 120;
        setTableWidth(String(width));
        setPanel(panel === 'table' ? null : 'table');
      }, { active: panel === 'table' })),
    ]) : null,
  };
  const visibleGroups = [...new Set(groups)].filter((group): group is FountainToolbarGroupId => group in groupRenderers);

  return (
    <div ref={wrapper} className="fountain-toolbar-wrap" lang={lang} dir={dir} onKeyDown={event => {
      if (event.defaultPrevented || event.nativeEvent.isComposing) return;
      if (panel) {
        if (event.key !== 'Escape') return;
        closePanel();
      // A closed panel returns focus to its button. Reuse editor history keys
      // there while native fields keep their own undo and composition behavior.
      } else if (!editor.editable || !(event.target as HTMLElement).closest('[data-fountain-toolbar-action]')
        || !historyPlugin.spec.props!.handleKeyDown!(editor, event.nativeEvent)) return;
      event.preventDefault(); event.stopPropagation();
    }}>
      <FountainToolbarRoot className={className} label={toolbarLabel ?? t('Formatting and rich content')}>
        {visibleGroups.map((group) => groupRenderers[group]())}
        {extraActions}
        <input ref={fileInput} className="fountain-toolbar__file" type="file" accept="image/*" tabIndex={-1} aria-hidden="true" onChange={(event) => void chooseImage(event.target.files?.[0])} />
        <input ref={assetInput} className="fountain-toolbar__file" type="file" accept="audio/*,video/*,application/pdf,text/*,.zip" tabIndex={-1} aria-hidden="true" onChange={(event) => chooseAsset(event.target.files?.[0])} />
      </FountainToolbarRoot>
      {panel === 'link' && <form {...panelProps('link')} className="fountain-toolbar__popover is-link" onSubmit={submitLink}>
        <strong>{t(activeLink ? 'Edit link' : 'Add link')}</strong>
        <input aria-label={t('Link URL')} required inputMode="url" placeholder={t('https://example.com, /page, or mail@example.com')} value={url} onChange={(event) => setURL(event.target.value)} />
        {!activeLink && editor.state.selection.isCollapsed && <input aria-label={t('Link text')} required placeholder={t('Visible link text')} value={linkText} onChange={(event) => setLinkText(event.target.value)} />}
        <input aria-label={t('Link title')} placeholder={t('Title (optional)')} value={linkTitle} onChange={(event) => setLinkTitle(event.target.value)} />
        <select aria-label={t('Link destination')} value={linkTarget} onChange={(event) => setLinkTarget(event.target.value as '_blank' | '_self')}>
          <option value="_blank">{t('Open in a new tab')}</option>
          <option value="_self">{t('Open in this tab')}</option>
        </select>
        {activeLink && <a className="fountain-toolbar__link-preview" href={activeLink.href} target={activeLink.target} rel={activeLink.target === '_blank' ? 'noopener noreferrer' : undefined}>{t('Open current link')}</a>}
        <button type="submit">{t(activeLink ? 'Save link' : 'Apply link')}</button>
        {activeLink && <button type="button" onClick={() => { removeLink(editor); closePanel(); }}>{t('Remove link')}</button>}
        <button type="button" onClick={closePanel}>{t('Cancel')}</button>
      </form>}
      {panel === 'text-style' && <form {...panelProps('text-style')} className="fountain-toolbar__popover is-text-style" onSubmit={(event) => event.preventDefault()}>
        <strong>{t('Text styles')}</strong>
        <p className="fountain-toolbar__hint">{t('Apply one property at a time. Blank values mean unset or mixed text.')}</p>
        <fieldset className="fountain-toolbar__style-field">
          <label>{t('Font family')}
            <input
              aria-label={t('Font family')}
              list={fontFamilyListId}
              maxLength={320}
              placeholder={t(activeTextStyle.mixed.includes('fontFamily') ? 'Mixed fonts' : 'For example Inter, sans-serif')}
              value={fontFamilyValue}
              onChange={(event) => setFontFamilyValue(event.target.value)}
            />
          </label>
          <div className="fountain-toolbar__style-actions">
            <button type="button" disabled={!fontFamilyValue.trim()} onClick={() => applyTextStyle('Font family', () => setFontFamily(editor, fontFamilyValue))}>{t('Apply font')}</button>
            <button type="button" onClick={() => { unsetFontFamily(editor); setFontFamilyValue(''); setTextStyleError(''); }}>{t('Remove font')}</button>
          </div>
        </fieldset>
        <datalist id={fontFamilyListId}>
          {['system-ui', 'Inter, sans-serif', 'Arial, sans-serif', 'Georgia, serif', 'Courier New, monospace', 'Noto Sans JP, sans-serif'].map((family) => <option key={family} value={family} />)}
        </datalist>
        <fieldset className="fountain-toolbar__style-field">
          <label>{t('Font size')}
            <input aria-label={t('Font size')} placeholder={t(activeTextStyle.mixed.includes('fontSize') ? 'Mixed sizes' : '16px, 12pt, 1rem, or 100%')} value={fontSizeValue} onChange={(event) => setFontSizeValue(event.target.value)} />
          </label>
          <div className="fountain-toolbar__style-actions">
            <button type="button" disabled={!fontSizeValue.trim()} onClick={() => applyTextStyle('Font size', () => setFontSize(editor, fontSizeValue))}>{t('Apply size')}</button>
            <button type="button" onClick={() => { unsetFontSize(editor); setFontSizeValue(''); setTextStyleError(''); }}>{t('Remove size')}</button>
          </div>
        </fieldset>
        <fieldset className="fountain-toolbar__style-field">
          <label>{t('Character spacing')}
            <input aria-label={t('Character spacing')} placeholder={t(activeTextStyle.mixed.includes('letterSpacing') ? 'Mixed spacing' : '0pt, 1.5pt, or -0.5pt')} value={letterSpacingValue} onChange={event => setLetterSpacingValue(event.target.value)} />
          </label>
          <div className="fountain-toolbar__style-actions">
            <button type="button" disabled={!letterSpacingValue.trim()} onClick={() => applyTextStyle('Character spacing', () => setLetterSpacing(editor, letterSpacingValue))}>{t('Apply spacing')}</button>
            <button type="button" onClick={() => { unsetLetterSpacing(editor); setLetterSpacingValue(''); setTextStyleError(''); }}>{t('Remove spacing')}</button>
          </div>
        </fieldset>
        <fieldset className="fountain-toolbar__style-field">
          <label>{t('Line height')}
            <input aria-label={t('Line height')} placeholder={t(activeTextStyle.mixed.includes('lineHeight') ? 'Mixed line heights' : '1.5, 24px, or 150%')} value={lineHeightValue} onChange={(event) => setLineHeightValue(event.target.value)} />
          </label>
          <div className="fountain-toolbar__style-actions">
            <button type="button" disabled={!lineHeightValue.trim()} onClick={() => applyTextStyle('Line height', () => setLineHeight(editor, lineHeightValue))}>{t('Apply line height')}</button>
            <button type="button" onClick={() => { unsetLineHeight(editor); setLineHeightValue(''); setTextStyleError(''); }}>{t('Remove line height')}</button>
          </div>
        </fieldset>
        {editor.state.schema.nodes.inline_direction && <label>{t('Selected text direction')}
          <select aria-label={t('Selected text direction')} value={String(getActiveInlineDirection(editor)?.node.attrs.dir ?? '')} disabled={!editor.editable}
            onChange={event => {
              const value = event.currentTarget.value as '' | 'auto' | 'ltr' | 'rtl';
              applyTextStyle('Selected text direction', () => setInlineDirection(editor, value || undefined));
            }}>
            <option value="">{t('No isolation')}</option><option value="auto">{t('Automatic isolation')}</option>
            <option value="ltr">{t('Left to right')}</option><option value="rtl">{t('Right to left')}</option>
          </select>
        </label>}
        <fieldset className="fountain-toolbar__style-field">
          <label>{t('Text colour')} <input aria-label={t('Text colour')} type="color" value={styleColor} onChange={(event) => setStyleColor(event.target.value)} /></label>
          <div className="fountain-toolbar__style-actions">
            <button type="button" onClick={() => applyTextStyle('Text colour', () => setTextColor(editor, styleColor))}>{t('Apply colour')}</button>
            <button type="button" onClick={() => { unsetMark(editor, 'text_color'); setTextStyleError(''); }}>{t('Remove colour')}</button>
          </div>
        </fieldset>
        <fieldset className="fountain-toolbar__style-field">
          <label>{t('Background colour')} <input aria-label={t('Background colour')} type="color" value={styleBackground} onChange={(event) => setStyleBackground(event.target.value)} /></label>
          <div className="fountain-toolbar__style-actions">
            <button type="button" onClick={() => applyTextStyle('Background colour', () => setBackgroundColor(editor, styleBackground))}>{t('Apply background')}</button>
            <button type="button" onClick={() => { unsetBackgroundColor(editor); setTextStyleError(''); }}>{t('Remove background')}</button>
          </div>
        </fieldset>
        {textStyleError && <p className="fountain-toolbar__error" role="alert">{t('{label} is invalid for this selection.', { label: t(textStyleError) })}</p>}
        <button type="button" onClick={closePanel}>{t('Close')}</button>
      </form>}
      {panel === 'highlight' && <form {...panelProps('highlight')} className="fountain-toolbar__popover is-highlight" onSubmit={(event) => {
        event.preventDefault();
        if (setMark(editor, 'highlight', { color: highlightColor })) closePanel();
      }}>
        <strong>{t('Highlight text')}</strong>
        <label>{t('Colour')} <input aria-label={t('Highlight colour')} type="color" value={highlightColor} onChange={(event) => setHighlightColor(event.target.value)} /></label>
        <button type="submit">{t('Apply highlight')}</button>
        <button type="button" disabled={!isMarkActive(editor, 'highlight')} onClick={() => { unsetMark(editor, 'highlight'); closePanel(); }}>{t('Remove highlight')}</button>
        <button type="button" onClick={closePanel}>{t('Cancel')}</button>
      </form>}
      {panel === 'image' && <form {...panelProps('image')} className="fountain-toolbar__popover is-image" onSubmit={submitImage}>
        <strong>{t(activeImage ? 'Edit image' : 'Add image')}</strong>
        {!activeImage && <select aria-label={t('Image placement')} value={imagePlacement} onChange={(event) => {
          const placement = event.target.value as 'block' | 'inline';
          setImagePlacement(placement);
          setImageWidth(placement === 'inline' ? 'auto' : '100%');
          setImageHeight(placement === 'inline' ? '1em' : 'auto');
        }}>
          <option value="block">{t('Block image')}</option>
          <option value="inline">{t('Inline with text')}</option>
        </select>}
        <label>{imageURLLabel}
          <input aria-label={imageURLLabel} required={!embedded} inputMode="url"
            placeholder={t(embedded ? 'Keep embedded image' : 'https://example.com/image.jpg')}
            value={url} onChange={(event) => setURL(event.target.value)} />
        </label>
        <label>{t('Alternative text')} <input aria-label={t('Alternative text')} placeholder={t('Describe the image')} value={alt} onChange={(event) => setAlt(event.target.value)} /></label>
        <label>{t('Title (optional)')} <input aria-label={t('Image title')} placeholder={t('Title (optional)')} value={imageTitle} onChange={(event) => setImageTitle(event.target.value)} /></label>
        {!activeImage?.inline && imagePlacement === 'block' && (imageNode?.childCount
          ? <p>{t('Edit the formatted caption directly beneath the image.')}</p>
          : <label>{t('Caption (optional)')} <textarea aria-label={t('Image caption')} placeholder={t('Caption (optional)')} value={caption} onChange={(event) => setCaption(event.target.value)} /></label>)}
        <label>{t('Width')} <input aria-label={t('Image width')} required placeholder={t('100% or 640px')} value={imageWidth} onChange={(event) => setImageWidth(event.target.value)} /></label>
        <label>{t('Height')} <input aria-label={t('Image height')} required placeholder={t('auto')} value={imageHeight} onChange={(event) => setImageHeight(event.target.value)} /></label>
        {!activeImage?.inline && imagePlacement === 'block' && <select aria-label={t('Image alignment')} value={imageAlign} onChange={(event) => setImageAlign(event.target.value as 'left' | 'center' | 'right')}>
          <option value="left">{t('Align left')}</option>
          <option value="center">{t('Align center')}</option>
          <option value="right">{t('Align right')}</option>
        </select>}
        <details>
          <summary>{t('Responsive sources')}</summary>
          <label>{t('Source set')} <input aria-label={t('Image source set')} placeholder={t('small.jpg 480w, large.jpg 1200w')} value={imageSrcset} onChange={(event) => setImageSrcset(event.target.value)} /></label>
          <label>{t('Responsive sizes')} <input aria-label={t('Image sizes')} placeholder={t('(max-width: 600px) 100vw, 600px')} value={imageSizes} onChange={(event) => setImageSizes(event.target.value)} /></label>
        </details>
        <div className="fountain-toolbar__image-actions">
          <button type="submit">{t(activeImage ? 'Save image' : 'Insert URL')}</button>
          <button type="button" onClick={() => fileInput.current?.click()}>{t(activeImage ? 'Replace file' : 'Choose file')}</button>
          {activeImage && <button type="button" onClick={() => { deleteImage(editor); closePanel(); }}>{t('Delete image')}</button>}
          <button type="button" onClick={closePanel}>{t('Close')}</button>
        </div>
        {uploadSnapshot && <div className="fountain-image-upload" role="status" aria-live="polite">
          <span>{uploadMessage(uploadSnapshot)}</span>
          {uploadSnapshot.status === 'uploading' && <>
            <progress max="1" value={uploadSnapshot.progress} />
            <button type="button" onClick={() => imageTask?.cancel()}>{t('Cancel upload')}</button>
          </>}
          {uploadSnapshot.status === 'failed' && <button type="button" onClick={() => void imageTask?.retry().catch((error) => onError?.(error))}>{t('Retry upload')}</button>}
        </div>}
      </form>}
      {panel === 'media' && <form {...panelProps('media')} className="fountain-toolbar__popover is-media" onSubmit={submitMedia}>
        <strong>{t(activeMedia ? 'Edit media' : 'Add media')}</strong>
        <select aria-label={t('Media type')} value={mediaKind} disabled={Boolean(activeMedia)} onChange={(event) => {
          const kind = event.target.value as AssetUploadKind | 'embed';
          setMediaKind(kind);
          setMediaHeight(kind === 'embed' ? '360px' : 'auto');
        }}>
          <option value="audio">{t('Audio')}</option>
          <option value="video">{t('Video')}</option>
          <option value="file">{t('Downloadable file')}</option>
          <option value="embed">{t('Approved embed')}</option>
        </select>
        <input aria-label={t('Media URL')} required inputMode="url" placeholder={t(mediaKind === 'embed' ? 'YouTube or Vimeo URL' : 'https://cdn.example.com/file')} value={mediaURL} onChange={(event) => setMediaURL(event.target.value)} />
        {mediaKind === 'file' ? <>
          <input aria-label={t('File name')} required placeholder={t('Visible file name')} value={mediaFileName} onChange={(event) => setMediaFileName(event.target.value)} />
          <input aria-label={t('File MIME type')} placeholder={t('application/pdf')} value={mediaMimeType} onChange={(event) => setMediaMimeType(event.target.value)} />
          <input aria-label={t('Download file name')} placeholder={t('Optional downloaded filename')} value={mediaDownloadName} onChange={(event) => setMediaDownloadName(event.target.value)} />
          <textarea aria-label={t('File description')} placeholder={t('Description (optional)')} value={mediaCaption} onChange={(event) => setMediaCaption(event.target.value)} />
        </> : <>
          <input aria-label={t('Media title')} required={mediaKind === 'embed'} placeholder={t(mediaKind === 'embed' ? 'Accessible embed title' : 'Title (optional)')} value={mediaTitle} onChange={(event) => setMediaTitle(event.target.value)} />
          <textarea aria-label={t('Media caption')} placeholder={t('Caption (optional)')} value={mediaCaption} onChange={(event) => setMediaCaption(event.target.value)} />
        </>}
        {mediaKind === 'video' && <input aria-label={t('Video poster URL')} inputMode="url" placeholder={t('Poster image URL (optional)')} value={mediaPoster} onChange={(event) => setMediaPoster(event.target.value)} />}
        {(mediaKind === 'video' || mediaKind === 'embed') && <>
          <label>{t('Width')} <input aria-label={t('Media width')} required placeholder={t('100% or 640px')} value={mediaWidth} onChange={(event) => setMediaWidth(event.target.value)} /></label>
          <label>{t('Height')} <input aria-label={t('Media height')} required placeholder={t('auto or 360px')} value={mediaHeight} onChange={(event) => setMediaHeight(event.target.value)} /></label>
          <select aria-label={t('Media alignment')} value={mediaAlign} onChange={(event) => setMediaAlign(event.target.value as MediaAlignment)}>
            <option value="left">{t('Align left')}</option>
            <option value="center">{t('Align center')}</option>
            <option value="right">{t('Align right')}</option>
          </select>
        </>}
        {(mediaKind === 'audio' || mediaKind === 'video') && <details>
          <summary>{t('Playback and accessibility')}</summary>
          <select aria-label={t('Media preload')} value={mediaPreload} onChange={(event) => setMediaPreload(event.target.value as MediaPreload)}>
            <option value="none">{t('Do not preload')}</option>
            <option value="metadata">{t('Preload metadata')}</option>
            <option value="auto">{t('Allow preload')}</option>
          </select>
          <label className="fountain-toolbar__check"><input type="checkbox" checked={mediaControls} onChange={(event) => setMediaControls(event.target.checked)} /> {t('Show controls')}</label>
          <label className="fountain-toolbar__check"><input type="checkbox" checked={mediaAutoplay} onChange={(event) => setMediaAutoplay(event.target.checked)} /> {t('Autoplay')}</label>
          <label className="fountain-toolbar__check"><input type="checkbox" checked={mediaLoop} onChange={(event) => setMediaLoop(event.target.checked)} /> {t('Loop')}</label>
          <label className="fountain-toolbar__check"><input type="checkbox" checked={mediaMuted} onChange={(event) => setMediaMuted(event.target.checked)} /> {t('Muted')}</label>
          {mediaKind === 'video' && <label className="fountain-toolbar__check"><input type="checkbox" checked={mediaPlaysInline} onChange={(event) => setMediaPlaysInline(event.target.checked)} /> {t('Play inline on mobile')}</label>}
          <p>{t('Use the tracks attribute to add caption tracks.')}</p>
        </details>}
        {mediaKind === 'embed' && <p className="fountain-toolbar__hint">{t('The default policy accepts YouTube and Vimeo and renders privacy-enhanced, sandboxed iframes. Hosts can replace the provider allowlist.')}</p>}
        <div className="fountain-toolbar__image-actions">
          <button type="submit">{t(activeMedia ? 'Save media' : 'Insert URL')}</button>
          {assetUpload && mediaKind !== 'embed' && <button type="button" onClick={() => assetInput.current?.click()}>{t(activeMedia ? 'Replace file' : 'Choose file')}</button>}
          {activeMedia && <button type="button" onClick={() => { deleteMedia(editor); closePanel(); }}>{t('Delete media')}</button>}
          <button type="button" onClick={closePanel}>{t('Close')}</button>
        </div>
        {assetSnapshot && <div className="fountain-image-upload" role="status" aria-live="polite">
          <span>{uploadMessage(assetSnapshot)}</span>
          {assetSnapshot.status === 'uploading' && <>
            <progress max="1" value={assetSnapshot.progress} />
            <button type="button" onClick={() => assetTask?.cancel()}>{t('Cancel upload')}</button>
          </>}
          {assetSnapshot.status === 'failed' && <button type="button" onClick={() => void assetTask?.retry().catch((error) => onError?.(error))}>{t('Retry upload')}</button>}
        </div>}
      </form>}
      {panel === 'code' && <form {...panelProps('code')} className="fountain-toolbar__popover is-code" onSubmit={submitCodeLanguage}>
        <strong>{t('Code block')}</strong>
        <input
          aria-label={t('Code language')}
          required
          list={languageListId}
          maxLength={50}
          pattern="[A-Za-z0-9_.+#-]+"
          placeholder={t('Language, for example typescript')}
          value={codeLanguage}
          onChange={(event) => setCodeLanguage(event.target.value)}
        />
        <datalist id={languageListId}>
          {CODE_BLOCK_LANGUAGES.map((language) => <option key={language} value={language} />)}
        </datalist>
        {activeCodeNode?.type.spec.attrs?.dir && <label>{t('Reading direction')}
          <select aria-label={t('Code reading direction')} value={String(activeCodeNode.attrs.dir ?? '')} disabled={!editor.editable}
            onChange={(event) => activeCodeBlock && setNodeAttributes(editor, activeCodeBlock.path, { dir: event.target.value || undefined })}>
            <option value="">{t('Inherit from document')}</option><option value="ltr">{t('Left to right')}</option>
            <option value="rtl">{t('Right to left')}</option><option value="auto">{t('Automatic')}</option>
          </select>
          <span className="fountain-toolbar__hint">{t('Presentation only; source characters are unchanged. Ordinary Markdown fences do not store reading direction.')}</span>
        </label>}
        <label className="fountain-toolbar__check">
          <input
            aria-label={t('Show code line numbers')}
            type="checkbox"
            checked={activeCodeBlock?.lineNumbers ?? true}
            onChange={(event) => toggleCodeBlockLineNumbers(editor, event.target.checked)}
          />
          {t('Line numbers')}
        </label>
        <button type="submit">{t('Apply')}</button>
        <button type="button" onClick={closePanel}>{t('Cancel')}</button>
      </form>}
      {panel === 'table' && tableSelected && <form {...panelProps('table')} className="fountain-toolbar__popover is-table-tools" onSubmit={(event) => event.preventDefault()}>
        <div className="fountain-toolbar__table-heading">
          <strong>{t('Table options')}</strong>
          <p className="fountain-toolbar__hint">{t('Changes apply to the cell containing the cursor. Select adjacent cells with Shift-click before merging.')}</p>
        </div>
        {activeTable?.table.type.spec.attrs?.dir && <fieldset><legend>{t('Reading direction')}</legend>
          <label>{t('Table reading direction')} <select aria-label={t('Table reading direction')} value={String(activeTable.table.attrs.dir ?? '')} disabled={!editor.editable}
            onChange={(event) => setNodeAttributes(editor, activeTable.tablePath, { dir: event.target.value || undefined })}>
            <option value="">{t('Inherit')}</option><option value="ltr">{t('Left to right')}</option><option value="rtl">{t('Right to left')}</option><option value="auto">{t('Automatic')}</option>
          </select></label>
          <p className="fountain-toolbar__hint">{t('Changes column layout and inherited text direction. Explicit cell and paragraph overrides remain unchanged.')}</p>
        </fieldset>}
        <fieldset><legend>{t('Selection')}</legend>
          {menuTool('select-table', 'Select whole table', selectWholeTable, { disabled: !activeTable })}
          {menuTool('select-row', 'Select row', () => selectTableRow(editor), { disabled: !activeTable })}
          {menuTool('select-column', 'Select column', () => selectTableColumn(editor), { disabled: !activeTable })}
          {menuTool('merge-cells', 'Merge selected cells', () => mergeTableCells(editor), { disabled: !(editor.state.selection instanceof CellSelection) || editor.state.selection.cellPaths.length < 2 })}
          {menuTool('split-cell', 'Split merged cell', () => splitTableCell(editor), { disabled: !activeTable || (activeTable.cell.colspan === 1 && activeTable.cell.rowspan === 1) })}
        </fieldset>
        <fieldset><legend>{t('Rows')}</legend>
          {menuTool('add-table-row-above', 'Add row above', () => addTableRow(editor, 'before'), { disabled: !activeTable })}
          {menuTool('add-table-row-below', 'Add row below', () => addTableRow(editor, 'after'), { disabled: !activeTable })}
          {menuTool('delete-table-row', 'Delete current row', () => deleteTableRow(editor), { disabled: !activeTable })}
          {menuTool('toggle-header-row', 'Make/unmake header row', () => toggleTableHeaderRow(editor), { disabled: !activeTable })}
          {menuTool('toggle-row-repeat-header', 'Repeat row on pages', toggleRowRepetition, { disabled: !activeRow?.type.spec.attrs?.repeatHeader, active: rowRepeats })}
          <p className="fountain-toolbar__hint">{t('Only consecutive repeating rows at the top can repeat. A rowspan crossing into body rows prevents safe repeated copies. This does not change cell colour or header roles.')}</p>
        </fieldset>
        <fieldset><legend>{t('Columns')}</legend>
          {menuTool('add-table-column-left', 'Add column left', () => addTableColumnOnSide(editor, 'left'), { disabled: !activeTable || !tableDirection })}
          {menuTool('add-table-column-right', 'Add column right', () => addTableColumnOnSide(editor, 'right'), { disabled: !activeTable || !tableDirection })}
          {!tableDirection && <p className="fountain-toolbar__hint">{t('Left/right insertion needs a mounted editor table. If multiple views have different layouts, focus the intended editor first.')}</p>}
          {menuTool('delete-table-column', 'Delete current column', () => deleteTableColumn(editor), { disabled: !activeTable })}
          {menuTool('toggle-header-column', 'Make/unmake header column', () => toggleTableHeaderColumn(editor), { disabled: !activeTable })}
        </fieldset>
        <fieldset><legend>{t('Cell')}</legend>
          {menuTool('toggle-header-cell', 'Make/unmake this cell a header', () => toggleTableHeaderCell(editor), { disabled: !activeTable })}
          <label>{t('Column width')} <input aria-label={t('Table column width')} required type="number" min="40" max="2000" step="1" value={tableWidth} onChange={(event) => setTableWidth(event.target.value)} /></label>
          {menuTool('column-width', 'Apply width', () => resizeTableColumn(editor, Number(tableWidth)), { disabled: !activeTable })}
        </fieldset>
        <div className="fountain-toolbar__table-footer">
          {menuTool('delete-table', 'Delete entire table', () => { deleteTable(editor); closePanel(); }, { danger: true })}
          <button type="button" onClick={closePanel}>{t('Close')}</button>
        </div>
      </form>}
      {panel === 'insert-table' && <form {...panelProps('insert-table')} className="fountain-toolbar__popover is-table" onSubmit={(event) => {
        event.preventDefault();
        if (insertTable(editor, { rows: Number(tableRows), columns: Number(tableColumns), headerRow: true })) closePanel();
      }}>
        <strong>{t('Insert table')}</strong>
        <label>{t('Rows')} <input aria-label={t('Table rows')} required type="number" min="1" max="50" step="1" value={tableRows} onChange={(event) => setTableRows(event.target.value)} /></label>
        <label>{t('Columns')} <input aria-label={t('Table columns')} required type="number" min="1" max="20" step="1" value={tableColumns} onChange={(event) => setTableColumns(event.target.value)} /></label>
        <button type="submit">{t('Insert')}</button>
        <button type="button" onClick={closePanel}>{t('Cancel')}</button>
      </form>}
      {panel === 'search' && <form {...panelProps('search')} className="fountain-toolbar__popover is-search" onSubmit={(event) => { event.preventDefault(); selectNextMatch(editor, query); }}>
        <strong>{query ? t('{count} matches', { count: countTextMatches(state?.doc ?? editor.state.doc, query) }) : t('Find in document')}</strong>
        <input aria-label={t('Find text')} required placeholder={t('Find')} value={query} onChange={(event) => setQuery(event.target.value)} />
        <input aria-label={t('Replacement text')} placeholder={t('Replace with')} value={replacement} onChange={(event) => setReplacement(event.target.value)} />
        <button type="submit">{t('Find next')}</button>
        <button type="button" onClick={() => replaceAllText(editor, query, replacement)}>{t('Replace all')}</button>
        <button type="button" onClick={closePanel}>{t('Close')}</button>
      </form>}
      <ClipboardHistoryMenu editor={editor} translate={translate} lang={lang} />
    </div>
  );
}
