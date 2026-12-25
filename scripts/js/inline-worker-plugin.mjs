import esbuild from 'esbuild';

export default function inlineWorkerPlugin(workerOptions) {
  return {
    name: 'inline-worker',
    setup(build) {
      build.onLoad({filter: /\.worker\.[jt]sx?$/}, async ({path}) => {
        const {outputFiles, metafile} = await esbuild.build({
          ...workerOptions,
          entryPoints: [path],
          bundle: true,
          write: false,
          metafile: true,
        });

        return {
          contents: `
export default function createWorker(name) {
  const blob = new Blob([${JSON.stringify(outputFiles[0].text)}], {type: 'text/javascript'});
  const url = URL.createObjectURL(blob);
  try {
    return new Worker(url, {name});
  } finally {
    URL.revokeObjectURL(url);
  }
}
`,
          loader: 'js',
          watchFiles: Object.keys(metafile.inputs),
        };
      });
    },
  };
}
