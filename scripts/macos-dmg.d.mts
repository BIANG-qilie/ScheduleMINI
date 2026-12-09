export function readProductVersion(rootDir?: string): {
  productName: string;
  version: string;
};

export function macosDmgPlan(rootDir?: string): {
  productName: string;
  version: string;
  appPath: string;
  outPath: string;
  outName: string;
  volname: string;
};

export function macosDmgCommands(input: {
  appPath: string;
  productName: string;
  outPath: string;
  stagingDir: string;
  rwPath: string;
  mountPoint: string;
}): string[][];
