import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

function mount() {
  const state: unknown[] = [];
  let instance: any;
  class Recognition {
    starts = 0;
    start() { this.starts++; }
    stop() { (this as any).onend?.(); }
    abort() {}
    constructor() { instance = this; }
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, value: { SpeechRecognition: Recognition } });
  const react = {
    useState(value: unknown) { const index = state.push(value) - 1; return [value, (next: unknown) => {state[index] = next;}]; },
    useRef(value: unknown) { return {current:value}; },
    useCallback(fn: unknown) { return fn; },
    useEffect(fn: () => unknown) { fn(); },
  };
  const code = ts.transpileModule(readFileSync("src/features/menu-input/useSpeechRecognition.ts", "utf8"), {compilerOptions:{module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022}}).outputText;
  const exports: any = {};
  new Function("require", "exports", code)(() => react, exports);
  const transcripts: string[] = [];
  const hook = exports.useSpeechRecognition((text: string) => transcripts.push(text), {lang:"en-IN"});
  hook.start();
  return {hook, state, transcripts, get engine() {return instance;}, restore() {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else delete (globalThis as any).window;
  }};
}

test("voice retries one silence timeout, then stops without a restart loop", () => {
  const m = mount(); try {
    assert.equal(m.engine.lang,"en-IN");
    assert.equal(m.engine.continuous,true);
    m.engine.onerror({error:"no-speech"}); m.engine.onend();
    assert.equal(m.engine.starts,2);
    m.engine.onerror({error:"no-speech"});
    assert.equal(m.engine.onend,null);
    assert.match(String(m.state[3]),/No speech/);
  } finally {m.restore();}
});
test("voice keeps editable interim text when the engine ends without a final result", () => {
  const m = mount(); try {
    m.engine.onresult({resultIndex:0,results:[Object.assign([{transcript:"Masala dosa sixty five rupees eight stock"}],{isFinal:false})]});
    m.engine.onend();
    assert.deepEqual(m.transcripts,["Masala dosa sixty five rupees eight stock"]);
  } finally {m.restore();}
});
test("stop prevents a pending silence retry and stale results are ignored", () => {
  const m = mount(); try {
    const lateResult=m.engine.onresult;
    m.engine.onerror({error:"no-speech"}); m.hook.stop();
    assert.equal(m.engine.starts,1);
    lateResult({resultIndex:0,results:[Object.assign([{transcript:"stale"}],{isFinal:true})]});
    assert.deepEqual(m.transcripts,[]);
  } finally {m.restore();}
});
