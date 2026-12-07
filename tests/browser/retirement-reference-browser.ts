import type { Page } from "@playwright/test";
import { build } from "esbuild";
import { resolve } from "node:path";

let referenceBundle: Promise<string> | undefined;

export async function useRetirementReference(page: Page) {
  referenceBundle ??= build({
    entryPoints: ["github-entry.tsx"], bundle: true, write: false, platform: "browser", format: "iife",
    jsx: "automatic", define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "retirement-reference",
      setup(builder) {
        builder.onResolve({ filter: /retirement\/retirement-entry$/ }, args => {
          if (args.importer === resolve("app/page.tsx")) return { path: resolve("tests/browser/retirement-reference-fixture.tsx") };
        });
      },
    }],
  }).then(result => result.outputFiles[0].text);
  const body = await referenceBundle;
  await page.route(/\/app\.js(?:\?|$)/, route => route.fulfill({ contentType: "text/javascript", body }));
}
