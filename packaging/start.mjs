// Starts Local Workers. Plain JavaScript, so an old Node can still explain what is wrong.
const [major, minor] = process.versions.node.split('.').map(Number);
if (major > 22 || (major === 22 && minor >= 18)) await import('./src/cli.ts');
else {
  console.error(`Local Workers needs Node.js 22.18 or newer. This computer has ${process.versions.node}. Get the current version from https://nodejs.org, then start the Claude app again.`);
  process.exit(1);
}
