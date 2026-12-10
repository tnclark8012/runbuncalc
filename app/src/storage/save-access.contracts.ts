export interface SaveDocument {
  uri: string;
  name: string;
  size: number | null;
  modifiedAt: number | null;
  preview?: SaveDocument;
}

export interface SaveAccessState {
  source: 'none' | 'file' | 'folder';
  access: 'unconfigured' | 'ready' | 'permission-required' | 'missing';
  folderUri: string | null;
  selectedUri: string | null;
  selectedFile: SaveDocument | null;
  canWrite?: boolean;
}

export interface SaveRead {
  document: SaveDocument;
  bytes: number;
  sha256: string;
  readAt: string;
  dataBase64?: string;
}

export type SaveTarget = 'snapshot' | 'rom';
export interface SaveTargetOptions {target?: SaveTarget}

export interface SaveAccessPlugin {
  getState(options?: SaveTargetOptions): Promise<SaveAccessState>;
  chooseFolder(options?: SaveTargetOptions): Promise<SaveAccessState>;
  chooseFile(options?: SaveTargetOptions): Promise<SaveAccessState>;
  listFiles(options?: SaveTargetOptions): Promise<{files: SaveDocument[]; truncated: boolean}>;
  selectFile(options: SaveTargetOptions & {uri: string}): Promise<SaveAccessState>;
  readSelected(options?: SaveTargetOptions & {includeData?: boolean}): Promise<SaveRead>;
  writeSelected(options: {
    expectedUri: string; expectedModifiedAt: number; expectedSha256: string; dataBase64: string;
  }): Promise<SaveRead & {backupName: string}>;
  /** Reads the .js# screenshot paired with the selected snapshot. Requires APK versionCode 3. */
  readSelectedPreview(options: {expectedUri: string}): Promise<{document: SaveDocument; dataBase64: string}>;
  /** Overwrites the paired screenshot with a JPEG, without a backup. Requires APK versionCode 3. */
  writeSelectedPreview(options: {expectedUri: string; expectedPreviewUri: string; dataBase64: string}): Promise<{document: SaveDocument}>;
  forget(options?: SaveTargetOptions): Promise<SaveAccessState>;
}
