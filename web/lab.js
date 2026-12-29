// Local trusted UI. Fixture content is assigned as text, never as markup.
const MAX_EVENTS = 64;
const MAX_TEXT = 1024;
const byId = id => document.getElementById(id);
const editors = {input: byId('editor-input'), textarea: byId('editor-textarea'), editable: byId('editor-editable')};
const events = [];
let omittedEvents = 0;
let traceSource = 'manual-keyboard';
let activeCase;
let data;
const variantNames = ['normal','serif','fallback','main-block-fallback','anywhere','break-all','spacing','narrow-height','ellipsis','first-letter'];
const textFromScalars = fixture => String.fromCodePoint(...fixture.scalars.map(hex => Number.parseInt(hex,16)));
const units = value => Array.from({length: value.length}, (_, i) => value.charCodeAt(i).toString(16).toUpperCase().padStart(4,'0'));
const scalarHex = value => Array.from(value, ch => ch.codePointAt(0).toString(16).toUpperCase().padStart(4,'0'));
function bounded(value) {
  const text = String(value ?? '');
  return {utf16Length:text.length, utf16Units:units(text.slice(0,MAX_TEXT)), truncated:text.length>MAX_TEXT};
}
function capture(target) {
  const element = editors[target];
  if (!element) throw new Error('Unknown editor');
  const value = target === 'editable' ? element.textContent : element.value;
  const result = {target, text:bounded(value)};
  if(target==='editable') result.renderedText=bounded(element.innerText);
  if (target !== 'editable') {
    result.selection = {start:element.selectionStart,end:element.selectionEnd,direction:element.selectionDirection,unit:'UTF-16-code-unit'};
  } else {
    const sel = document.getSelection();
    const nodePath = node => {
      if (!node || !element.contains(node)) return null;
      const steps=[];
      while (node !== element) {
        const parent = node.parentNode;
        if (!parent || steps.length >= 16) return null;
        steps.unshift(Array.prototype.indexOf.call(parent.childNodes,node));
        node = parent;
      }
      return steps;
    };
    const anchor = nodePath(sel?.anchorNode);
    const focus = nodePath(sel?.focusNode);
    result.selection = anchor !== null && focus !== null ? {
      anchor:{path:anchor,offset:sel.anchorOffset,nodeType:sel.anchorNode.nodeType},
      focus:{path:focus,offset:sel.focusOffset,nodeType:sel.focusNode.nodeType},
      rangeCount:sel.rangeCount,
      direction:sel.isCollapsed?'collapsed':(sel.direction || 'not-exposed'),
      unit:'DOM-node-offset',
      range:sel.rangeCount ? {startPath:nodePath(sel.getRangeAt(0).startContainer),startOffset:sel.getRangeAt(0).startOffset,
        endPath:nodePath(sel.getRangeAt(0).endContainer),endOffset:sel.getRangeAt(0).endOffset} : null,
    } : null;
  }
  return result;
}
function fixtureMetadata() {
  return {caseId:activeCase.id,caseDigest:activeCase.caseDigest,profile:data.profile,corpusDigest:data.corpusDigest,category:activeCase.category};
}
function clearTrace() { events.length=0; omittedEvents=0; }
function setFixture(id) {
  const fixture = data.cases.find(c => c.id === id);
  if (!fixture) throw new Error('Unknown fixture');
  activeCase = fixture;
  byId('case-select').value = id;
  const text = textFromScalars(fixture);
  byId('fixture').textContent = text;
  for (const [name, editor] of Object.entries(editors)) {
    if (name==='editable') editor.textContent=text; else editor.value=text;
  }
  byId('rendering').replaceChildren();
  for (const variant of variantNames) {
    const wrapper = document.createElement('div');
    const label = document.createElement('span');
    label.textContent = variant;
    const sample = document.createElement('div');
    sample.classList.add('sample', variant);
    sample.dataset.variant=variant;
    sample.lang='hi';
    sample.textContent=text;
    wrapper.append(label,sample);
    byId('rendering').append(wrapper);
  }
  clearTrace();
  return fixture.id;
}
function prepare(target, mode, empty=false) {
  if (!editors[target]) throw new Error('Unknown editor');
  traceSource=mode;
  clearTrace();
  const el=editors[target];
  const text=empty?'':textFromScalars(activeCase);
  if (target==='editable') {
    el.textContent=text; el.focus();
    const range=document.createRange(); range.selectNodeContents(el); range.collapse(false);
    const sel=document.getSelection(); sel.removeAllRanges(); sel.addRange(range);
  } else {
    el.value=text; el.focus();
    el.setSelectionRange(el.value.length,el.value.length);
  }
  return capture(target);
}
function trace(target) { return {...fixtureMetadata(),source:traceSource,physicalImeVerified:false,events:[...events],omittedEvents,final:capture(target)}; }
for (const [name,editor] of Object.entries(editors)) {
  for (const type of ['compositionstart','compositionupdate','compositionend','beforeinput','input','keydown','keyup','select']) {
    editor.addEventListener(type,event => {
      if (events.length>=MAX_EVENTS) { omittedEvents++; return; }
      events.push({type:event.type,target:name,source:traceSource,isTrusted:event.isTrusted,
        inputType:typeof event.inputType==='string'?event.inputType:null,
        data:typeof event.data==='string'?bounded(event.data):null,
        key:typeof event.key==='string'?bounded(event.key):null,
        isComposing:typeof event.isComposing==='boolean'?event.isComposing:null});
    });
  }
  // Prevent rich content and oversized manual inputs, while not altering ordinary fixture selection/action.
  editor.addEventListener('paste', e => e.preventDefault());
  editor.addEventListener('drop', e => e.preventDefault());
  if(name==='editable') editor.addEventListener('beforeinput',e=>{
    if(!e.isComposing && (editor.textContent.length+(e.data?.length??0)>MAX_TEXT)) e.preventDefault();
  });
}
function synthetic(target='input') {
  prepare(target,'synthetic-event-dispatch',true);
  const el=editors[target], text=textFromScalars(activeCase);
  const before=capture(target);
  for (const type of ['compositionstart','compositionupdate','compositionend']) {
    el.dispatchEvent(new CompositionEvent(type,{data:type==='compositionstart'?'':text,bubbles:true}));
  }
  el.dispatchEvent(new InputEvent('beforeinput',{data:text,inputType:'insertCompositionText',bubbles:true,cancelable:true,composed:true}));
  el.dispatchEvent(new InputEvent('input',{data:text,inputType:'insertCompositionText',bubbles:true,composed:true}));
  return {before,...trace(target),note:'Synthetic dispatch does not insert text or establish physical IME behavior.'};
}
function rect(r) { return {x:r.x,y:r.y,width:r.width,height:r.height}; }
async function layout() {
  await document.fonts.ready;
  const fontAvailability = data.fonts.map(font=>({
    family:font.family,sha256:font.sha256,
    loaded: Array.from(document.fonts).some(face=>face.family.replaceAll('"','')===font.family&&face.status==='loaded'),
    check:document.fonts.check(`24px "${font.family}"`,textFromScalars(activeCase)),
  }));
  const samples=Array.from(document.querySelectorAll('.sample'),element=>{
    const css=getComputedStyle(element);
    const range=document.createRange(); range.selectNodeContents(element);
    const rangeRects=Array.from(range.getClientRects(),rect);
    return {variant:element.dataset.variant,textScalars:scalarHex(element.textContent),
      bounds:rect(element.getBoundingClientRect()),rangeRects:rangeRects.slice(0,128),omittedRangeRects:Math.max(0,rangeRects.length-128),
      clientWidth:element.clientWidth,clientHeight:element.clientHeight,scrollWidth:element.scrollWidth,scrollHeight:element.scrollHeight,
      css:{fontFamily:css.fontFamily,fontSize:css.fontSize,lineHeight:css.lineHeight,letterSpacing:css.letterSpacing,
        overflowWrap:css.overflowWrap,wordBreak:css.wordBreak,whiteSpace:css.whiteSpace,textOverflow:css.textOverflow,overflow:css.overflow,firstLetterFontSize:getComputedStyle(element,'::first-letter').fontSize}};
  });
  return {...fixtureMetadata(),viewport:{width:innerWidth,height:innerHeight,deviceScaleFactor:devicePixelRatio},fontAvailability,samples,
    limitation:'Layout geometry and font readiness do not prove per-glyph font use or correct shaping. Visual/native review required.'};
}
function display(value) { byId('output').textContent=JSON.stringify(value,null,2); }
async function init() {
  const response=await fetch('/cases.json',{cache:'no-store',credentials:'same-origin'});
  if(!response.ok) throw new Error('Unable to load fixture data');
  data=await response.json();
  for(const fixture of data.cases) {
    const option=document.createElement('option'); option.value=fixture.id;
    option.textContent=`${fixture.id} • ${fixture.category} • ${fixture.purpose}`;
    byId('case-select').append(option);
  }
  setFixture(data.cases[0].id);
  byId('case-select').addEventListener('change',e=>setFixture(e.target.value));
  byId('reset').addEventListener('click',()=>setFixture(activeCase.id));
  byId('mode').addEventListener('change',e=>{traceSource=e.target.value;clearTrace();});
  byId('clear-trace').addEventListener('click',clearTrace);
  byId('capture').addEventListener('pointerdown',e=>e.preventDefault());
  byId('capture').addEventListener('click',()=>display({...fixtureMetadata(),source:traceSource,physicalImeVerified:false,events:[...events],omittedEvents,editors:Object.keys(editors).map(capture)}));
  byId('synthetic').addEventListener('click',()=>{display(synthetic());clearTrace();traceSource=byId('mode').value;});
  byId('capture-layout').addEventListener('click',async()=>display(await layout()));
  globalThis.indicLab=Object.freeze({setFixture,prepare,capture,trace,synthetic,layout,fixtureText:()=>textFromScalars(activeCase)});
}
init().catch(()=>{byId('output').textContent='Fixture initialization failed. No diagnostic result.';});
