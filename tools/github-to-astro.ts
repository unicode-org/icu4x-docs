import fs from 'node:fs';
import { parseArgs } from "node:util";
import path from 'node:path';

// Hard code the tutorial names that are not version specific,
// So that they are not being transformed by this script
const ICU4X_NON_VERSION_SPECIFIC_FILES = [
  "README.md",
];

const TUTORIAL_ORDER = new Map<string, number>([
  ["quickstart.md", 0],
  ["data-management.md", 1],
  ["date-picker.md", 10], 
  ["date-picker-data.md", 11],
  ["data-provider-runtime.md", 50], 
]);

/**
 * class to represent the values passed from the CLI through to the helper methods
 */
class Context {
  icu4xVersion: string;
  icu4xRef: string;
  webDirName: string;
  sitePrefix: string;

  constructor(argsMap: {
    icu4xVersion: string;
    icu4xRef: string;
    webDirName: string;
    sitePrefix: string
  }) {
    this.icu4xVersion = argsMap["icu4xVersion"];
    this.icu4xRef = argsMap["icu4xRef"];
    this.webDirName = argsMap["webDirName"];
    this.sitePrefix = argsMap["sitePrefix"];
  }
}

/**
 * Return the string of the AstroJS markdown "frontmatter"
 * @param foundTitle The page title string found from the H1 heading of the GH Markdown content
 * @returns the string of the AstroJS markdown "frontmatter"
 */
function icu4xAstroMdFrontMatter(foundTitle: string, order: number | undefined) {
  // special case for the quickstart tutorial title in ICU4X
  let title = foundTitle.replace(/Introduction to ICU4X for Rust/g, "Quickstart" );

  let frontMatterStr = "---" + "\n"
    + "title: " + title + "\n"
    + (order !== undefined ? "sidebar:\n    order: " + order + "\n" : "")
    + "---" + "\n";
  return frontMatterStr;
}

/**
 * Define rules of transformations to go from the Github Markdown to AstroJS.
 * Rules are given as pairs of regex patterns for detection and their corresponding replacement strings.
 */
const ICU4X_MD_REPLACEMENTS: Array<{pattern: string | RegExp; replacement: string}> = [
  // fix the code fence syntax highlighting language identifers
  {pattern: /```console.*/g, replacement: "```shell"},
  {pattern: /```command.*/g, replacement: "```shell"},
  {pattern: /```rust.*/g, replacement: "```rust"},

  // remove H1 titles from MD pages in Github (because Front Matter is the way to 
  // specify page titles in most static site generator tools including Astro)
  {pattern: /^# .*/g, replacement: ""},

  // convert asides/notes from an ICU4X convention into the Astro syntax for Asides
  {pattern: /^(💡 )?Note: ([\s\S]*?)(?:\n\n)/gm, replacement: ":::note\n$2\n:::\n\n"}
];

/**
 * Convert the Github Markdown file contents string into the string of the AstroJS Markdown file body,
 * where "body" is the AstroJS Markdown content that comes after the front matter.
 * Some transformations are stateless, and are thus defined in ICU4X_MD_REPLACEMENTS.
 * Other transformations are file- and version-specific, and thus must be expressed via
 * some amount of code, using the Context.
 * @param body Github Markdown file full contents
 * @param ctx
 * @returns the string of the AstroJS Markdown file "body" that follows the front matter
 */
function transformMdBody(body: string, ctx: Context) {
  let replacementBody = body;
  for (let {pattern, replacement} of ICU4X_MD_REPLACEMENTS) {
    replacementBody = replacementBody.replace(pattern, replacement);
  }

  // convert Markdown links that work in Github (relative paths) into full URIs
  // that Astro JS needs, including the ICU4X prefix
  let { icu4xVersion, icu4xRef, webDirName, sitePrefix } = ctx;
  
  // in a relative link to any non-Markdown file, format the URL to the Github blob
  replacementBody = replacementBody.replace(
    /\]\((?!http)([^\)]*)(?<!.md)\)/g,
    "](" + "https://github.com/unicode-org/icu4x/tree/" + encodeURIComponent(icu4xRef) + "/tutorials/$1)"
  );

  // in a relative link to a Markdown file, that optionally starts with "./", but not "..", get rid of the trailing `.md`
  replacementBody = replacementBody.replace(
    /(\[.*?\])\((?!http)(?!\.\.)(\.\/)?(.*?)\.md\)/g,
    "$1(" + sitePrefix + "/" + webDirName + "/tutorials" + "/$3)"
  );

  // in a relative link to a Markdown file, that starts with "..", format the URL to the Github blob
  replacementBody = replacementBody.replace(
    /(\[.*?\])\((?!http)(\.\.)(.*?)\.md\)/g,
    "$1(" + "https://github.com/unicode-org/icu4x/tree/" + encodeURIComponent(icu4xRef) + "/tutorials/$2$3.md)"
  );

  // changes docs.rs links from `latest` version to the specific ICU4X version
  replacementBody = replacementBody.replace(
    /https:\/\/docs.rs\/(.*?)\/latest/g,
    "https://docs.rs/$1/" + icu4xVersion
  )

  // changes jsDelivr icu links to the specific ICU4X version
  replacementBody = replacementBody.replace(
    /https:\/\/cdn\.jsdelivr\.net\/npm\/icu@[0-9.]+\/lib\/index\.mjs/g,
    "https://cdn.jsdelivr.net/npm/icu@" + icu4xVersion + ".0/lib/index.mjs"
  )

  // changes unpkg icu links to the specific ICU4X version
  replacementBody = replacementBody.replace(
    /https:\/\/unpkg\.com\/icu@[0-9.]+/g,
    "https://unpkg.com/icu@" + icu4xVersion + ".0"
  )

  // changes tsdoc links to the specific ICU4X version
  replacementBody = replacementBody.replace(
    /https:\/\/icu4x\.unicode\.org\/[0-9_]+\/tsdoc/g,
    "https://icu4x.unicode.org/" + webDirName + "/tsdoc"
  )

  return replacementBody;
}

/**
 * Get the entire AstroJS Markdown file string, given the relevant info of the Github Markdown file.
 * @param content String of Github Markdown file contents
 * @param inFilePath Path string of input Github Markdown file
 * @param ctx 
 * @returns The AstroJS Markdown file contents string, including front matter and "body"
 */
function icu4xGfmToAstroMd(content: string, inFilePath: string, ctx: Context) {
  // JS regex appears to match (.*) only to the end of the line, and JS regex does
  // not behave well when putting the EOL $ symbol at the end of the regex.
  const titleHeadingRegexMatch = /^# (.*)/.exec(content);
  // get page title from first H1 heading. if not existent, then throw exception
  const foundTitle = titleHeadingRegexMatch![1];

  const order = TUTORIAL_ORDER.get(inFilePath.split('/')[inFilePath.split('/').length - 1]);

  const frontMatter = icu4xAstroMdFrontMatter(foundTitle, order);

  let replacementContent = transformMdBody(content, ctx);

  return frontMatter + "\n" + replacementContent;
}

/**
 * Read an input GH Markdown file and write the transformed AstroJS content to the output file
 * @param inFilePath String of input file path
 * @param outFilePath String of output file path
 * @param ctx 
 * @returns Return the string of the transformed Markdown appropriate for AstroJS
 */
function readConvertWriteFile(inFilePath: string, outFilePath: string, ctx: Context) {
  let data: string = "";

  try {
    data = fs.readFileSync(inFilePath, { encoding: 'utf8' });
  } catch (err) {
    console.error('Could not read file: ' + inFilePath, err);
    process.exit(1);
  }

  const transformedData = icu4xGfmToAstroMd(data, inFilePath, ctx);

  try {
    fs.writeFileSync(outFilePath, transformedData, {flag: "w+"});
    // file written successfully
  } catch (err) {
    console.error('Could not write to file: ' + outFilePath, err);
    process.exit(1);
  }
  return;
}

function convertDirFiles(inDirPath: string, outDirPath: string, ctx: Context) {
  const dirEntries = fs.readdirSync(inDirPath, {withFileTypes: true});
  const fileOnlyEntries = dirEntries.filter((e) => e.isFile());
  const mdFileEntries = fileOnlyEntries.filter((e) => e.name.endsWith(".md"));
  const versionSpecificMdFileEntries = mdFileEntries.filter((e) => (!(ICU4X_NON_VERSION_SPECIFIC_FILES.includes(e.name))));

  fs.mkdirSync(path.join(outDirPath, "tutorials"), {recursive: true});

  for (let file of versionSpecificMdFileEntries) {
    const fileBaseName = file.name;
    const inFilePath = path.join(inDirPath, fileBaseName);
    let outFilePath = "";

    outFilePath = path.join(outDirPath, "tutorials", fileBaseName);

    readConvertWriteFile(inFilePath, outFilePath, ctx);
  }
}

function generateDemoMd(outDirPath: string, ctx: Context) {
  const demoMdPath = path.join(outDirPath, 'demo.md');
  if (!fs.existsSync(demoMdPath)) {
    const { webDirName } = ctx;
    const demoContent = `---
title: Interactive Demo
tableOfContents: false
---

This uses Rust-to-WASM compilation to run ICU4X in the browser.

<iframe src="/${webDirName}/wasmdemo/index.html" style="width:770px; height:calc(100vh - 350px)" frameborder="0" scroll="none"></iframe>

<script>

document.getElementsByClassName("sl-markdown-content")[0].style = "width: 770px;"; // min-width for web demo

document.getElementsByTagName('iframe')[0].addEventListener("load", function (e) {
    (e.target.contentDocument || e.target.contentWindow.document).getElementsByTagName("body")[0].style = "margin-left: 0;";
});

</script>
`;
    fs.writeFileSync(demoMdPath, demoContent, { encoding: 'utf8' });
  }
}

/**
 * Print CLI usage
 */
function printHelp() {
  console.log("Convert ICU4X Github repo Markdown tutorials to Astro MDX files");
  console.log();
  console.log("Usage:");
  console.log("\tnpm run icu4x-convert -- --icu4xDir=<input-dir> --icu4xVersion=<minor version> [--icu4xRef=<ICU4X-git-ref>] [--dartVersion=<dart-version>] [--sitePrefix=<site-prefix-str-else-emptystr>] [--overwrite] [--outputScriptPath=<path>]");
  console.log();
  console.log("Options:");
  console.log("\t--dartVersion=<dart-version>\tDart version for pub.dev documentation link (default: <icu4xVersion>.0)");
  console.log();
  console.log("Example: npm run icu4x-convert -- --icu4xDir=../path/to/icu4x/ --icu4xVersion=2.1 [--icu4xRef=release/2.1-draft] [--dartVersion=2.1.0] [--sitePrefix=/uriPrefix] [--overwrite] [--outputScriptPath=build-artifacts.sh]");
}

/**
 * Parse CLI args
 * @returns Parsed CLI structure per API
 */
function parseCLIArgs() {
  let parsedArgs = parseArgs({
    options: {
      icu4xDir: {
        type: "string",
        short: "i",
      },
      icu4xVersion: {
        type: "string",
      },
      icu4xRef: {
        type: "string",
      },
      dartVersion: {
        type: "string",
      },
      // site prefix, as used by static site generator tools.
      // if this were hosted on Github pages,
      sitePrefix: {
        type: "string",
      },
      overwrite: {
        type: "boolean",
        default: false,
      },
      outputScriptPath: {
        type: "string",
      },
    }
  });
  let {values, positionals} = parsedArgs;
  try {
    let returnVal = {
      positionals: positionals,
      values: {
        icu4xDir: values["icu4xDir"] ?? (() => {throw new Error("Need icu4xDir")})(),
        icu4xVersion: values["icu4xVersion"] ?? (() => {throw new Error("Need icu4xVersion")})(),
        icu4xRef: values["icu4xRef"] || `release/${values["icu4xVersion"]}`,
        dartVersion: values["dartVersion"] || `${values["icu4xVersion"]}.0`,
        sitePrefix: values["sitePrefix"] ?? "",  // default value for sitePrefix is "" because
                                                 // URIs for base site icu4x.unicode.org do not need
                                                 // a prefix, unlike hosting on Github Pages
        overwrite: values["overwrite"] ?? false,
        outputScriptPath: values["outputScriptPath"],
      }
    };

    if ((values.icu4xVersion.match(/\./g) || []).length > 1) {
      console.log("use only a minor version, e.g. 2.1")
      process.exit(1);
    }
    return returnVal;
  } catch (err) {
    console.error('Missing CLI options.', err);
    printHelp();
    process.exit(1);
  }
}

// "main"

try {
  let root = path.join(import.meta.dirname, '..');

  const parsedArgs = parseCLIArgs();
  console.log("argv", process.argv);
  let {values, positionals} = parsedArgs;

  const icu4xDir = path.resolve(root, values["icu4xDir"]);
  const icu4xVersion = values["icu4xVersion"];
  const icu4xRef = values["icu4xRef"];
  const dartVersion = values["dartVersion"];
  const sitePrefix = values["sitePrefix"];
  const overwrite = values["overwrite"];
  const outputScriptPath = values["outputScriptPath"];
  const webDirName = icu4xVersion.replace('.', '_');
  const artifactsDir = path.join(root, 'public', webDirName);
  const outputDirPath = path.join(root, 'src/content/docs', webDirName);

  const context = new Context({icu4xVersion, icu4xRef, webDirName, sitePrefix});

  await convertDirFiles(path.join(icu4xDir, 'tutorials'), outputDirPath, context);
  generateDemoMd(outputDirPath, context);
  
  console.log("Markdown conversion finished successfully");
  console.log();

  const versionConfigSnippet = `{
					label: 'Version ${icu4xVersion}',
					badge: latest_dir_name == '${webDirName}' ? { text: 'New', variant: 'success' } : undefined,
					items: [
						{
							label: 'Code examples',
							link: 'https://github.com/unicode-org/icu4x/tree/${icu4xRef}/examples',
							badge: { text: '↗', variant: 'tip' },
							attrs: { target: '_blank' },
						},
						{
							label: 'Interactive Demo',
							slug: '${webDirName}/demo',
						},
						{
							label: 'API documentation',
							items: [
								{
									label: 'Rust',
									link: 'https://docs.rs/icu/${icu4xVersion}',
									badge: { text: '↗', variant: 'tip' },
									attrs: { target: '_blank' },
								},
								{
									label: 'C++',
									link: '/${webDirName}/cppdoc/',
									badge: { text: '↗', variant: 'tip' },
									attrs: { target: '_blank' },
								},
								{
									label: 'Dart',
									link: 'https://pub.dev/documentation/icu4x/${dartVersion}/',
									badge: { text: '↗', variant: 'tip' },
									attrs: { target: '_blank' },
								},
								{
									label: 'TypeScript',
									link: '/${webDirName}/tsdoc/',
									badge: { text: '↗', variant: 'tip' },
									attrs: { target: '_blank' },
								},
							],
						},
						{
							label: 'Tutorials',
							items: [{ autogenerate: { directory: '${webDirName}/tutorials' } }],
						},
					],
					collapsed: latest_dir_name != '${webDirName}',
				},`;

  const redirectEntriesSnippet = `\t\t"/${webDirName}": "/${webDirName}/tutorials/quickstart",\n\t\t'/${webDirName}/tutorials': '/${webDirName}/tutorials/quickstart',`;

  if (overwrite) {
    const versionFilePath = path.join(root, 'src', 'version.mjs');
    const versionRegex = /(export\s+)?const latest_version = ['"].*?['"];/;
    let versionContent = fs.readFileSync(versionFilePath, { encoding: 'utf8' });
    if (!versionRegex.test(versionContent)) {
      console.error(`Error: Could not find latest_version declaration in src/version.mjs`);
      process.exit(1);
    }

    const astroConfigPath = path.join(root, 'astro.config.mjs');
    let configContent = fs.readFileSync(astroConfigPath, { encoding: 'utf8' });
    const marker = '// DO NOT DELETE: INSERT NEW VERSIONS HERE';
    
    if (!configContent.includes(marker)) {
      console.error(`Error: Could not find marker "${marker}" in astro.config.mjs`);
      process.exit(1);
    }

    versionContent = versionContent.replace(
      versionRegex,
      `export const latest_version = '${icu4xVersion}';`
    );

    const replacement = `${marker}\n\t\t\t\t${versionConfigSnippet.trim()}`;
    configContent = configContent.replace(marker, replacement);

    const redirectMarker = '// DO NOT DELETE: INSERT REDIRECTS HERE';

    if (configContent.includes(redirectMarker) && !configContent.includes(`"/${webDirName}":`)) {
      configContent = configContent.replace(
        redirectMarker,
        `${redirectEntriesSnippet.trim()}\n\t\t${redirectMarker}`
      );
    }

    fs.writeFileSync(versionFilePath, versionContent, { encoding: 'utf8' });
    fs.writeFileSync(astroConfigPath, configContent, { encoding: 'utf8' });
    console.log("Updated src/version.mjs and astro.config.mjs with new version configuration and redirects.");
    console.log();
  } else {
    console.log(versionConfigSnippet);
    console.log("Task: Add the above JSON to astro.config.mjs if it doesn't exist yet");
    console.log("Task: Update latest_version in src/version.mjs if this is the new latest release");
    console.log();
    console.log(redirectEntriesSnippet);
    console.log("Task: Add the above redirects to astro.config.mjs if they don't exist yet");
    console.log();
  }

  const commands = [
    `mkdir -p ${artifactsDir}`,
    `pushd ${icu4xDir} && doxygen tools/doxygen/config.doxy && mv tools/doxygen/html/ ${artifactsDir}/cppdoc; popd`,
    `pushd ${icu4xDir}/ffi/npm && make lib/index.mjs && typedoc --out ${artifactsDir}/tsdoc; popd`,
    `pushd ${icu4xDir}/tools/web-demo && npm install && npm run build && mkdir -p ${artifactsDir}/wasmdemo && cp -r public/. ${artifactsDir}/wasmdemo; popd`,
  ];

  const scriptContent = `#!/usr/bin/env bash
set -euo pipefail

${commands.join('\n')}
`;

  if (outputScriptPath) {
    const resolvedScriptPath = path.resolve(process.cwd(), outputScriptPath);
    fs.writeFileSync(resolvedScriptPath, scriptContent, { encoding: 'utf8', mode: 0o755 });
    fs.chmodSync(resolvedScriptPath, 0o755);
    console.log(`Saved artifact generation commands to ${resolvedScriptPath}`);
    console.log();
  }

  console.log(`Task: Make sure to dump artifacts in ${artifactsDir}:`);
  console.log("You will need dart, typedoc, doxygen, doxygen-awesomecss installed")
  console.log();
  for (const cmd of commands) {
    console.log(cmd);
  }

} catch (error: unknown) {
  if (error instanceof Error) {
    console.error(`Error: ${error.message}`);
    process.exit(1);
  }
}

