import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { root } from "./scripts";

/**
 * Dependabot updates the pin of an action in some workflows and not in
 * others (a workflow only one repository has, for example). One action, one
 * pin keeps every workflow on the same version.
 */

const files = globSync(
  [".github/workflows/*.yml", "tooling/github/**/action.yml"],
  { cwd: root },
);

/** Every pinned action with the set of commits it is pinned to. */
function pins(): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  for (const file of files) {
    const text = readFileSync(path.join(root, file), "utf8");
    for (const [, action = "", sha = ""] of text.matchAll(
      /uses:\s*([^@\s]+)@([0-9a-f]{40})/g,
    ))
      result.set(action, (result.get(action) ?? new Set()).add(sha));
  }
  return result;
}

/**
 * The upload-artifact steps of a workflow that upload a hidden file or
 * folder without `include-hidden-files: true`, by their first line.
 * actions/upload-artifact leaves out hidden files and folders unless told
 * otherwise, so a path like packages/ui/.vitest uploads nothing.
 */
function hiddenUploads(workflow: string): string[] {
  return workflow
    .split(/\n\s*- /)
    .filter((step) => step.includes("actions/upload-artifact@"))
    .filter((step) => {
      // The value of `path:`, on its line or in the indented lines after it.
      const value = /\n(\s*)path:([^\n]*(?:\n\1\s+[^\n]*)*)/.exec(step)?.[2];
      return (
        value !== undefined &&
        /(^|[\s/"'])\.[\w-]/.test(value) &&
        !/include-hidden-files:\s*true/.test(step)
      );
    })
    .map((step) => step.split("\n")[0] ?? "");
}

describe("the GitHub Actions", () => {
  it("finds the workflows", () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it("pin each action to one commit", () => {
    const multiple = [...pins()]
      .filter(([, shas]) => shas.size > 1)
      .map(([action]) => action);
    expect(multiple).toEqual([]);
  });

  it("upload hidden folders only with include-hidden-files", () => {
    const missing = files.flatMap((file) =>
      hiddenUploads(readFileSync(path.join(root, file), "utf8")).map(
        (step) => `${file}: ${step}`,
      ),
    );
    expect(missing).toEqual([]);
  });

  it("finds hidden paths in every form of path", () => {
    const step = (path: string, extra = "") =>
      `\n      - name: Keep\n        uses: actions/upload-artifact@abc\n        with:\n          ${path}${extra}\n`;
    expect(hiddenUploads(step("path: packages/ui/.vitest"))).toEqual([
      "name: Keep",
    ]);
    expect(hiddenUploads(step('path: ".vitest"'))).toEqual(["name: Keep"]);
    expect(
      hiddenUploads(
        step("path: |\n            coverage\n            packages/ui/.vitest"),
      ),
    ).toEqual(["name: Keep"]);
    expect(
      hiddenUploads(
        step(
          "path: packages/ui/.vitest",
          "\n          include-hidden-files: true",
        ),
      ),
    ).toEqual([]);
    expect(hiddenUploads(step("path: coverage"))).toEqual([]);
  });
});
