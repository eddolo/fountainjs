import { StarterKit } from '../../src/index';

function emphasis(name, tag) {
  const render = mark => [mark.attrs.legacyTag ?? name, 0];
  return { ...StarterKit.schema.marks[name],
    attrs: { legacyTag: { default: null, validate: value => value === null || value === tag } },
    parseDOM: [{ tag, getAttrs: () => ({ legacyTag: tag }) }],
    retainAttributesOnToggle: true, toDOM: render, toHTML: render,
  };
}

export const legacyEmphasisMarks = { strong: emphasis('strong', 'b'), em: emphasis('em', 'i') };
