import { execute } from "@/cli/execute";
import { resolveAppConfigDir } from "@/cli/paths";

async function main() {
  let configDir: string;
  try {
    configDir = resolveAppConfigDir();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    process.exit(5);
  }
  const code = await execute(process.argv.slice(2), {
    stdout: (text) => {
      process.stdout.write(text);
    },
    stderr: (text) => {
      process.stderr.write(text);
    },
    configDir,
  });
  process.exit(code);
}

void main();
