// install.ps1 runs the official Claude Code installer (claude.ai/install.ps1) in a child PowerShell, never in its own scope.
// That installer starts with Set-StrictMode -Version Latest · $ErrorActionPreference = "Stop" and ends a failure with `exit`: run by
// `irm | iex` in install.ps1's scope they stayed on for the rest of the install and in the user's window, and the `exit` closed the window
// (pes-bridge's install.ps1 had the same bug). The run on Windows is D23 · D24 · D25 in test_sel74_d_install_run — they go through the same
// child -Command line as a user, only the download (irm …) swapped for the fake file; this checks the text on every OS.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { REPO, read_rel } from "./helpers/sel74_env.ts";

const lines = (rel: string): string[] => read_rel(rel).split(/\r?\n/).filter((l) => !/^\s*#/.test(l));

const code = (): string[] => lines("scripts/install.ps1");
const child_at = (all: string[]): number => all.findIndex((l) => /&\s*\$psExe\b.*-Command\s+\$childCmd\b/i.test(l));

test("I1: install.ps1 pipes into Invoke-Expression only inside the single-quoted child -Command text, never in its own scope", () => {
  for (const l of code()) {
    if (!/\|\s*(?:iex|Invoke-Expression)\b|\bInvoke-Expression\b/i.test(l)) continue;
    assert.match(l, /^\s*\$childCmd\s*=\s*'[^']*'\s*\+\s*\$fetch\s*\+\s*' \| iex'\s*$/, `same-scope Invoke-Expression: ${l.trim()}`);
  }
});

test("I2: the official installer is fetched by irm from claude.ai in a child PowerShell (TLS 1.2 set in the child), and its exit code is checked right after", () => {
  const all = code();
  assert.ok(all.some((l) => /^\s*\$fetch\s*=\s*'irm https:\/\/claude\.ai\/install\.ps1'\s*$/.test(l)), "the download is irm https://claude.ai/install.ps1");
  const built = all.find((l) => /^\s*\$childCmd\s*=/.test(l)) ?? "";
  assert.match(built, /'\[Net\.ServicePointManager\]::SecurityProtocol = \[Net\.SecurityProtocolType\]::Tls12; '/, "the child sets TLS 1.2 itself");
  const at = child_at(all);
  assert.ok(at >= 0, "a child PowerShell runs $childCmd");
  assert.match(all[at] as string, /-NoProfile\b/i);
  assert.ok(all.slice(at + 1, at + 3).some((l) => /\$global:LASTEXITCODE/.test(l)), "its exit code is read right after");
});

test("I3: the fake-installer seam PES_INSTALL_CLAUDE_INSTALLER is honoured only in test mode (with PES_INSTALL_MIRROR), and only in place of the download", () => {
  const uses = code().filter((l) => l.includes("$env:PES_INSTALL_CLAUDE_INSTALLER"));
  assert.ok(uses.length > 0, "the seam exists");
  for (const l of uses) {
    assert.match(l, /\$env:PES_INSTALL_MIRROR\s+-and\s+\$env:PES_INSTALL_CLAUDE_INSTALLER/, `only with the mirror: ${l.trim()}`);
    assert.match(l, /\$fetch\s*=\s*"Get-Content -Raw -LiteralPath '"/, `only as the download: ${l.trim()}`);
    assert.doesNotMatch(l, /-File\b/, `not a separate -File path: ${l.trim()}`);
  }
});

test("I5: $LASTEXITCODE is cleared right before the child, so a child that never started is not read as the bootstrap's 0", () => {
  const all = code();
  const at = child_at(all);
  assert.ok(at > 0, "a child PowerShell runs $childCmd");
  assert.match(all[at - 1] as string, /^\s*\$global:LASTEXITCODE\s*=\s*\$null\s*$/, all[at - 1]);
});

test("I6: every test seam named in install.ps1's header is listed in tests/README.md and docs/plan/stage-2-db-guarantees.md", () => {
  const all = read_rel("scripts/install.ps1").replace(/^\uFEFF/, "").split(/\r?\n/);
  const head = all.slice(0, all.findIndex((l) => l.trim() !== "" && !/^\s*#/.test(l))).join("\n");
  const seams: string[] = head.slice(head.indexOf("시험·CI 용 이음매")).match(/PES_[A-Z_]+/g) ?? [];
  assert.ok(seams.includes("PES_INSTALL_CLAUDE_INSTALLER"), seams.join(" "));
  for (const doc of ["tests/README.md", "docs/plan/stage-2-db-guarantees.md"]) {
    const text = read_rel(doc);
    for (const s of new Set(seams)) assert.ok(text.includes(`\`${s}`), `${doc} does not list the seam ${s}`);
  }
});

test("I4: no scripts/*.ps1 turns strict mode off to hide the leak, and none reads .Source off a Get-Command that may be empty", () => {
  for (const f of readdirSync(join(REPO, "scripts")).filter((n) => n.endsWith(".ps1"))) {
    for (const l of lines(`scripts/${f}`)) {
      assert.doesNotMatch(l, /Set-StrictMode\s+-Off/i, `${f}: ${l.trim()}`);
      assert.doesNotMatch(l, /\(\s*Get-Command\b[^\n]*\)\.Source\b/i, `${f}: read .Source only after the result was checked: ${l.trim()}`);
    }
  }
});
