import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { describe, expect, it } from "vitest";
import { isDirectRun } from "../src/cli";

const projectRoot = new URL("..", import.meta.url).pathname;
const linkRoot = join(projectRoot, "tmp/test-fixtures/cli-link");
const cliSource = join(projectRoot, "src/cli.ts");

// pnpm 的 link: 把包链进 node_modules：经链接运行时 argv[1] 是链接路径，import.meta.url 是真实路径。
function linkedCli(): string {
	mkdirSync(linkRoot, { recursive: true });
	const link = join(linkRoot, "cli.ts");
	rmSync(link, { force: true });
	symlinkSync(cliSource, link);
	return link;
}

describe("cli run through a symbolic link", () => {
	it("compares the real paths of argv[1] and the module", () => {
		const link = linkedCli();
		const moduleUrl = pathToFileURL(cliSource).href;

		expect(isDirectRun(link, moduleUrl)).toBe(true);
		expect(isDirectRun(cliSource, moduleUrl)).toBe(true);
		expect(isDirectRun(join(projectRoot, "src/index.ts"), moduleUrl)).toBe(
			false,
		);
		expect(isDirectRun(undefined, moduleUrl)).toBe(false);
		expect(isDirectRun(join(linkRoot, "missing.ts"), moduleUrl)).toBe(false);
	});

	it("runs and serves when started through the link", () => {
		const link = linkedCli();
		const help = spawnSync(
			process.execPath,
			["--import", "tsx", link, "--help"],
			{
				cwd: projectRoot,
				encoding: "utf8",
			},
		);
		expect(help.status).toBe(0);
		expect(help.stdout).toMatch(/^Usage:/u);

		const served = spawnSync(
			process.execPath,
			["--import", "tsx", link, "--serve", "--mode", "literal"],
			{
				cwd: projectRoot,
				encoding: "utf8",
				input: `${JSON.stringify({ path: "a.adoc", text: "= 甲\n" })}\n`,
			},
		);
		expect(served.status).toBe(0);
		expect(served.stderr).toBe("");
		expect(JSON.parse(served.stdout)).toMatchObject({
			path: "a.adoc",
			document: { mode: "literal", title: { text: "甲" } },
		});
	});
});
