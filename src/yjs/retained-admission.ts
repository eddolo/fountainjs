import * as Y from 'yjs';
import {applyOwnedV1} from './checkpoint-decoder';
import {comparisonBytes} from './checkpoint-encoder';
import type {Node,Schema} from '../core/schema';
import {checkpointWire as wire,type RetainedCheckpoint,verifyRetainedCheckpoint} from './retained-checkpoint';
import {RetainedRoomError} from './retained-room-store';
import {assertRetainedWireData} from './retained-wire';
import type {DocumentRoomSnapshot} from './document-room';
import {projectRetainedRoomAttributes, type YjsStructuredAttributesOptions} from './structured-attributes';
import {retainedStructuredMap} from './retained-structured-map';

export interface RetainedAdmissionLease {
  readonly key:string;readonly epoch:string;readonly revision:number;
  readonly protocol:'retained';readonly room:string;readonly identity:string;
}

/** The host supplies an already initialized, authorized room snapshot. A live
 * provider must not autoconnect before this barrier. Authority mode binds the
 * verified session before transport starts. Authentication and first-room
 * provisioning remain the host authority's responsibility. */
export interface RetainedAdmission {
  readonly schemaVersion:string;
  readonly load:(signal:AbortSignal)=>RetainedCheckpoint|DocumentRoomSnapshot|Promise<RetainedCheckpoint|DocumentRoomSnapshot>;
  readonly authority?:{
    readonly key:string;
    readonly bind:(lease:RetainedAdmissionLease,signal:AbortSignal)=>void|Promise<void>;
  };
}

export function snapshotRetainedAdmission(input:RetainedAdmission):RetainedAdmission {
  const schemaVersion=input?.schemaVersion,load=input?.load,authority=input?.authority;
  if(typeof schemaVersion!=='string'||!schemaVersion.trim()||schemaVersion.length>200||/[\u0000-\u001f\u007f]/.test(schemaVersion)||typeof load!=='function')throw new TypeError('Invalid retained admission contract.');
  let owned:RetainedAdmission['authority'];
  if(authority!==undefined){const key=authority?.key,bind=authority?.bind;if(typeof key!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,193}$/.test(key)||typeof bind!=='function')throw new TypeError('Invalid retained authority admission contract.');owned=Object.freeze({key,bind});}
  return Object.freeze({schemaVersion,load,...(owned?{authority:owned}:{})});
}

/** Metadata is checked before checkpoint byte access. These fields are
 * consistency fences, never credentials or a substitute for host authorization. */
export function readRetainedAdmission(input:RetainedCheckpoint|DocumentRoomSnapshot,admission:RetainedAdmission,previous?:RetainedAdmissionLease):{checkpoint:RetainedCheckpoint;reference?:Omit<RetainedAdmissionLease,'room'|'identity'>} {
  if(!admission.authority)return {checkpoint:input as RetainedCheckpoint};
  const snapshot=wire.fields(input as DocumentRoomSnapshot,'checkpoint,epoch,key,phase,protocol,revision');
  if(snapshot.phase==='frozen')throw new Error('Authority admission refused: room is frozen.');
  if(snapshot.key!==admission.authority.key||snapshot.protocol!=='retained'||snapshot.phase!=='active'||typeof snapshot.epoch!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(snapshot.epoch)||!Number.isSafeInteger(snapshot.revision)||snapshot.revision<0)throw new Error('Invalid or incompatible authority admission metadata.');
  if(previous&&snapshot.epoch!==previous.epoch)throw new Error('Authority epoch changed; preserve the pending draft and replace the session explicitly.');
  if(previous&&snapshot.revision<previous.revision)throw new Error('Authority admission revision regressed; cached snapshot refused.');
  return {checkpoint:snapshot.checkpoint as RetainedCheckpoint,reference:Object.freeze({key:snapshot.key,epoch:snapshot.epoch,revision:snapshot.revision,protocol:'retained'})};
}

// A copied writer can issue different operations at the same client clock.
// Compare both merge orders before admitting a nonempty local draft. A valid
// deletion may retain its old payload on only one side, so normalize GC and
// split boundaries in disposable copies if the raw encodings differ.
function normalized(update:Uint8Array):Uint8Array {
  const copy=new Y.Doc();
  try {
    applyOwnedV1(copy,update);
    return comparisonBytes(copy,update);
  } finally { copy.destroy(); }
}

/** Validate the complete merge in isolation. The caller can inspect the result
 * and reject a draft conflict before any shared client state is changed. */
export async function prepareRetainedAdmission(document:Y.Doc,checkpoint:RetainedCheckpoint,schema:Schema,schemaVersion:string,room:string,structured?:Omit<YjsStructuredAttributesOptions,'map'>):Promise<{readonly document:Node;readonly identity:string;install(origin:unknown):void}> {
  const restored=await verifyRetainedCheckpoint(checkpoint,schema,schemaVersion);
  const {manifest,update}=restored.checkpoint;
  let staged:Y.Doc|undefined=restored.document;
  try{
    if(staged.store.pendingStructs||staged.store.pendingDs)throw new RetainedRoomError('invalid-update','Update has unresolved dependencies; retain it and resend complete shared state.');
    const incomingMap=retainedStructuredMap(staged,manifest.room);
    if(manifest.room!==room)throw new Error('Admission checkpoint belongs to another namespace.');
    wire.assertIdle(document);assertRetainedWireData(document);
    // The checkpoint length only selects an encoder. The local history may
    // differ, including pending dependencies that require stock Yjs encoding.
    const before=comparisonBytes(document,update),roots=wire.roots(document),guid=document.guid,gc=document.gc;
    if(before.length>64*1024*1024)throw new Error('Admission client exceeds checkpoint bounds.');
    const inventory=new Map(roots.map(root=>[root.name,root]));
    for(const root of manifest.roots){const local=inventory.get(root.name);if(local&&local.kind!==root.kind&&local.kind!=='unresolved'&&root.kind!=='unresolved')throw new Error('Admission shared-root types conflict.');if(!local||local.kind==='unresolved')inventory.set(root.name,root);}
    const mergedRoots=wire.copyRoots([...inventory.values()]);
    const sameRootTypes=manifest.roots.every(root=>inventory.get(root.name)?.kind===root.kind);
    const canUseDelta = sameRootTypes && !document.store.pendingStructs && !document.store.pendingDs;
    const empty = before.length === 2;
    const reuse = canUseDelta && (empty || wire.sameBytes(before,update));
    // Only byte equality proves the client already has every deletion.
    // Apply an empty V1 transaction to retain the provider origin on reconnect.
    // Both the verified checkpoint getter and the delta encoder return private bytes.
    const incoming = !canUseDelta || empty ? update : reuse ? new Uint8Array(2)
      : Y.encodeStateAsUpdate(staged,Y.encodeStateVector(document));
    const hasLocalRoots = mergedRoots.length !== manifest.roots.length;
    let stagedUpdate=update;
    // A two-byte empty V1 delta has neither records nor deletion ranges.
    // Only this case leaves the isolated local replay completely untouched.
    const localOnly = canUseDelta && incoming.length === 2 && incoming[0] === 0 && incoming[1] === 0;
    if(reuse){
      // Keep local declarations even when they contributed no wire records.
      if (hasLocalRoots) wire.declare(staged,mergedRoots);
    }else{
      staged=wire.load(before,mergedRoots,guid);
      if (!localOnly) applyOwnedV1(staged,incoming);
      if(staged.store.pendingStructs||staged.store.pendingDs)throw new Error('Admission has unresolved shared dependencies.');
      stagedUpdate=comparisonBytes(staged,update);
    }
    if(retainedStructuredMap(staged,room)!==incomingMap)throw new Error('Admission changed the saved structured attribute map.');
    staged.gc=gc;
    const project=(copy:Y.Doc,base:Node)=>projectRetainedRoomAttributes(copy,base,room,structured);
    let value:Node;
    // Even a stale client may merge to exactly the archive already verified.
    // Compare full updates because state vectors omit deletion ranges.
    if(!reuse&&!(sameRootTypes&&wire.sameBytes(stagedUpdate,update))){
      value=await wire.replay(staged,schema,room,{update:stagedUpdate,identity:manifest.roomId,project,replayed:localOnly ? before : undefined});
    }else{
      // Identical wire bytes and root types preserve the verified base model.
      // Apply the overlay against the merged inventory, including local roots.
      value=project(staged,restored.baseDocument);
      // With no additional roots or host overlay, the isolated checkpoint
      // has only been read since verification and needs no second encoding.
      if (!reuse || hasLocalRoots || structured) wire.assertUnchanged(staged,stagedUpdate,mergedRoots);
    }
    if(!reuse){
      const reverse=restored.document;
      reverse.gc=false;
      wire.declare(reverse,mergedRoots);
      applyOwnedV1(reverse,before);
      const reversed=comparisonBytes(reverse,stagedUpdate);
      if(!wire.sameBytes(stagedUpdate,reversed)&&!wire.sameBytes(normalized(stagedUpdate),normalized(reversed)))
        throw new Error('Conflicting writer history. Preserve both drafts and recover the edits before reconnecting.');
    }
    let installed=false;
    return Object.freeze({document:value,identity:manifest.roomId,install(origin:unknown){
      if(installed)throw new Error('Admission candidate already installed.');
      wire.assertUnchanged(document,before,roots);
      if(document.guid!==guid||document.gc!==gc)throw new Error('Admission client options changed during validation.');
      installed=true;wire.declare(document,mergedRoots);applyOwnedV1(document,incoming,origin);
    }});
  }finally{if(staged!==restored.document)staged?.destroy();restored.document.destroy();}
}
