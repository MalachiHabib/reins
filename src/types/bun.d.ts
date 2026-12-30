declare const Bun: {
  embeddedFiles: readonly (Blob & { name: string })[];
  Archive: new (data: Uint8Array) => { files: () => Promise<Map<string, File>> };
};
