import type * as Monaco from 'monaco-editor';
import { useEffect, useRef, useState } from 'react';
import { wrapFieldsWithMeta } from 'tinacms';

const MINIMUM_HEIGHT = 75;
const LOAD_TIMEOUT_MS = 10_000;

/**
 * One shared load for the whole page. The first desktop code field starts it;
 * later fields, and React StrictMode's second mount under `tinacms dev`, reuse
 * it. It is never cancelled. A CDN failure leaves one unhandled rejection from
 * the loader's internal promise (library behaviour, accepted) and the loader
 * keeps rejecting for the rest of the session, also for Tina's raw-MDX editor,
 * until a reload. The field falls back to a textarea.
 *
 * `@monaco-editor/loader` is imported dynamically so Tina's admin build keeps
 * it out of the initial bundle. `monaco-editor` is used for types only: the
 * loader fetches the real thing from the CDN, sharing Tina's pinned version.
 */
let monacoPromise: Promise<typeof Monaco> | undefined;
const loadMonaco = () => {
  monacoPromise ??= import('@monaco-editor/loader').then(
    ({ default: loader }) => loader.init() as Promise<typeof Monaco>
  );
  return monacoPromise;
};

const withTimeout = <T,>(promise: Promise<T>, ms: number) =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });

const isTouchDevice = () =>
  typeof window !== 'undefined' &&
  window.matchMedia('(pointer: coarse)').matches;

type Mode = 'loading' | 'monaco' | 'textarea';

export default wrapFieldsWithMeta(({ input, field }) => {
  const value = typeof input.value === 'string' ? input.value : '';
  const label = typeof field.label === 'string' ? field.label : 'Code';
  const [mode, setMode] = useState<Mode>(() =>
    isTouchDevice() ? 'textarea' : 'loading'
  );
  const [height, setHeight] = useState(MINIMUM_HEIGHT);
  const containerRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<Monaco.editor.IStandaloneCodeEditor | null>(null);
  // Latest props for the editor's change listener, which outlives renders.
  const onChangeRef = useRef(input.onChange);
  onChangeRef.current = input.onChange;
  // Latest value for the editor, which is created after an async load
  const valueRef = useRef(value);
  valueRef.current = value;
  // The text the editor and the form last agreed on. Replaying it into the
  // editor (a form reset) must not be written back to the form.
  const syncedRef = useRef(value);
  // Texts the editor has sent to the form that the form has not echoed back.
  // `value` lags typing by a render, so an echo of older text is not an outside
  // change and must not reset the editor.
  const pendingRef = useRef<string[]>([]);

  // Mount Monaco on desktop. The editor needs the container, so the container
  // renders in every mode that can still become the editor.
  useEffect(() => {
    if (isTouchDevice()) return;
    let unmounted = false;
    let editor: Monaco.editor.IStandaloneCodeEditor | undefined;

    withTimeout(loadMonaco(), LOAD_TIMEOUT_MS).then(
      (monaco) => {
        const container = containerRef.current;
        if (unmounted || !container) return;
        // 0.55 moved the TypeScript defaults to the top-level `typescript` namespace.
        monaco.typescript?.javascriptDefaults?.setDiagnosticsOptions({
          noSemanticValidation: true,
          noSyntaxValidation: true,
        });
        syncedRef.current = valueRef.current;
        editor = monaco.editor.create(container, {
          value: valueRef.current,
          language: 'javascript',
          theme: 'vs',
          ariaLabel: label,
          minimap: { enabled: false },
          wordWrap: 'on',
          lineNumbers: 'on',
          automaticLayout: true,
          scrollBeyondLastLine: false,
          tabSize: 2,
          fontSize: 14,
          folding: false,
          renderLineHighlight: 'none',
          fixedOverflowWidgets: true,
          scrollbar: { alwaysConsumeMouseWheel: false },
          quickSuggestions: false,
          suggestOnTriggerCharacters: false,
          hover: { enabled: false },
          parameterHints: { enabled: false },
        });
        editorRef.current = editor;
        const resize = () =>
          setHeight(Math.max(editor?.getContentHeight() ?? 0, MINIMUM_HEIGHT));
        editor.onDidContentSizeChange(resize);
        editor.onDidChangeModelContent(() => {
          // A reset replays the field value into the editor; writing it back
          // would parse stored real spaces and mark the form dirty.
          const text = editor?.getValue();
          if (text !== undefined && text !== syncedRef.current) {
            syncedRef.current = text;
            pendingRef.current.push(text);
            onChangeRef.current(text);
          }
        });
        resize();
        setMode('monaco');
      },
      () => {
        if (!unmounted) setMode('textarea');
      }
    );

    return () => {
      unmounted = true;
      editor?.dispose();
      editorRef.current = null;
    };
  }, []);

  // Form reset or other outside change: replace the model, but never for an
  // echo of text the editor sent itself, or typing is undone mid-keystroke.
  useEffect(() => {
    const echo = pendingRef.current.indexOf(value);
    if (echo !== -1) {
      pendingRef.current.splice(0, echo + 1);
      return;
    }
    pendingRef.current = [];
    const editor = editorRef.current;
    if (editor && editor.getValue() !== value) {
      syncedRef.current = value;
      editor.setValue(value);
    }
  }, [value]);

  if (mode === 'textarea') {
    return (
      <textarea
        {...input}
        value={value}
        aria-label={label}
        autoCapitalize='off'
        autoCorrect='off'
        spellCheck={false}
        className='block min-h-32 w-full resize-y rounded-md border border-gray-200 px-3 py-2 font-mono text-sm text-gray-800 shadow-inner focus:border-blue-500 focus:outline-none'
      />
    );
  }

  return (
    <div className='relative mb-2 mt-0.5 min-w-0 overflow-hidden rounded-lg border border-gray-200 shadow-md'>
      {mode === 'loading' && (
        <div className='absolute inset-0 z-10 flex items-center justify-center bg-gray-50 text-sm text-gray-400'>
          Loading editor…
        </div>
      )}
      <div ref={containerRef} style={{ height }} />
    </div>
  );
});
