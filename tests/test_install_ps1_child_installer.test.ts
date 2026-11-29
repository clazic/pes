// install.ps1 runs the official Claude Code installer (claude.ai/install.ps1) in a child PowerShell, never in its own scope.
// That installer starts with Set-StrictMode -Version Latest · $ErrorActionPreference = "Stop" and ends a failure with `exit`: run by
// `irm | iex` in install.ps1's scope they stayed on for the rest of the install and in the user's window, and the `exit` closed the window
// (the same bug as pes-bridge FIX-bridge-ci-1). The run on Windows is D23 · D24 in test_sel74_d_install_run; this checks the text on every OS.
import assert from "node:assert/strict";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { REPO, read_rel } from "./helpers/sel74_env.ts";

const lines = (rel: string): string[] => read_rel(rel).split(/\r?\n/).filter((l) => !/^\s*#/.test(l));

test("I1: install.ps1 does not pipe the official Claude installer into Invoke-Expression in its own scope", () => {
  for (const l of lines("scripts/install.ps1")) {
    if (!/claude\.ai\/install\.ps1/.test(l) || !/\|\s*(?:iex|Invoke-Expression)\b/i.test(l)) continue;
    assert.match(l, /&\s*\$psExe\s+-NoProfile\s+-ExecutionPolicy\s+Bypass\s+-Command\b/i, `same-scope run of the official installer: ${l.trim()}`);
  }
});

test("I2: install.ps1 runs the official Claude installer in a child PowerShell and checks its exit code", () => {
  const all = lines("scripts/install.ps1");
  const at = all.findIndex((l) => /&\s*\$psExe\s+-NoProfile\s+-ExecutionPolicy\s+Bypass\s+-Command\s+"[^"]*irm https:\/\/claude\.ai\/install\.ps1 \| iex"/.test(l));
  assert.ok(at >= 0, "a child PowerShell runs claude.ai/install.ps1");
  assert.ok(all.slice(at + 1, at + 3).some((l) => /\$LASTEXITCODE\s+-ne\s+0/.test(l)), "its exit code is checked right after");
});

test("I3: the fake-installer seam PES_INSTALL_CLAUDE_INSTALLER is honoured only in test mode (with PES_INSTALL_MIRROR), and only as a child -File", () => {
  const uses = lines("scripts/install.ps1").filter((l) => l.includes("$env:PES_INSTALL_CLAUDE_INSTALLER"));
  assert.ok(uses.length > 0, "the seam exists");
  for (const l of uses) {
    assert.match(l, /\$env:PES_INSTALL_MIRROR\s+-and\s+\$env:PES_INSTALL_CLAUDE_INSTALLER/, `only with the mirror: ${l.trim()}`);
    assert.match(l, /-NoProfile -ExecutionPolicy Bypass -File \$env:PES_INSTALL_CLAUDE_INSTALLER/, `as a child -File: ${l.trim()}`);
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
