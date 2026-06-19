import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'

const monacoGlobal = self as typeof self & {
  MonacoEnvironment?: {
    getWorker: () => Worker
  }
}

monacoGlobal.MonacoEnvironment = {
  getWorker() {
    return new editorWorker()
  }
}
