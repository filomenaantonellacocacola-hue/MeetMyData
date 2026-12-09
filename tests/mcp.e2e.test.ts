// T15 · punta a punta con un cliente MCP REAL (SDK) contra el servidor EMPAQUETADO (mcp/dist/meet-my-data-mcp.mjs) por stdio.
import { describe, it, expect, beforeAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(__dirname, '..');
const dist = path.join(root, 'mcp', 'dist', 'meet-my-data-mcp.mjs');

describe('servidor empaquetado', () => {
  beforeAll(() => {
    execFileSync(process.execPath, [path.join(root, 'mcp', 'build.mjs')], { cwd: root, stdio: 'pipe' });
  }, 120_000);

  it('es UN solo archivo, sin imports a node_modules ni a React/zustand', () => {
    const text = fs.readFileSync(dist, 'utf8');
    expect(text.startsWith('#!/usr/bin/env node')).toBe(true);
    // solo módulos internos de Node
    const imports = [...text.matchAll(/^import\s[^'"]*from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
    expect(imports.every((i) => i.startsWith('node:') || i === 'module')).toBe(true);
    const pkgs = fs.readFileSync(path.join(root, 'mcp', 'dist', 'bundled-packages.txt'), 'utf8').split('\n').filter(Boolean);
    expect(pkgs).not.toContain('react');
    expect(pkgs).not.toContain('zustand');
    expect(pkgs).not.toContain('konva');
  });

  it('cliente MCP real: lista las 11 herramientas y hace profile → query → create_dashboard → validate → rebuild → set_element_data → create_style', () => {
    const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mmd-e2e-')), 'salida');
    const log = execFileSync(process.execPath, [path.join(root, 'mcp', 'e2e', 'demo.mjs'), out], { cwd: root, encoding: 'utf8', timeout: 100_000 });
    expect(log).not.toMatch(/FALLA/);
    expect(log).toMatch(/Resumen: (\d+)\/\1 OK/);
    expect(log).toContain('lista las 11 herramientas del contrato');
    expect(fs.existsSync(path.join(out, 'trabajo', 'meet-my-data', 'ventas-2026', 'ventas-2026.mmd'))).toBe(true);
    expect(fs.existsSync(path.join(out, 'compartida', 'proyectos', 'ventas-2026.mmd'))).toBe(true);
  }, 120_000);
});
