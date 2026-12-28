/// <reference types="node" />

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const indexCss = readFileSync(new URL('./index.css', import.meta.url), 'utf8');
const dialogSource = readFileSync(new URL('./components/ui/dialog.tsx', import.meta.url), 'utf8');
const drawerSource = readFileSync(new URL('./components/ui/drawer.tsx', import.meta.url), 'utf8');

function normalizeSelector(selector: string): string {
  return selector.trim().replace(/\s+/g, ' ').replace(/"/g, "'");
}

/**
 * Extracts merged CSS declarations for an exact selector (either top-level or
 * inside an `@layer` block), stripping CSS comments so commented-out rules
 * cannot satisfy regression assertions.
 */
function getRuleDeclarations(css: string, targetSelector: string): Record<string, string> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const normalizedTarget = normalizeSelector(targetSelector);
  const declarations: Record<string, string> = {};

  let i = 0;

  function parseBlock(endIdx: number) {
    while (i < endIdx) {
      while (i < endIdx && /\s/.test(withoutComments[i])) i += 1;
      if (i >= endIdx) break;

      const headerStart = i;
      while (i < endIdx && withoutComments[i] !== '{' && withoutComments[i] !== ';') {
        i += 1;
      }
      if (i >= endIdx) break;

      const header = normalizeSelector(withoutComments.slice(headerStart, i));
      if (withoutComments[i] === ';') {
        i += 1;
        continue;
      }

      // Advance past `{` and locate its matching `}`.
      i += 1;
      const bodyStart = i;
      let depth = 1;
      while (i < endIdx && depth > 0) {
        if (withoutComments[i] === '{') depth += 1;
        else if (withoutComments[i] === '}') depth -= 1;
        i += 1;
      }
      const bodyEnd = i - 1;

      if (header.startsWith('@layer ')) {
        const afterBlock = i;
        i = bodyStart;
        parseBlock(bodyEnd);
        i = afterBlock;
        continue;
      }

      const selectors = header.split(',').map(normalizeSelector);
      if (selectors.includes(normalizedTarget)) {
        const body = withoutComments.slice(bodyStart, bodyEnd);
        for (const decl of body.split(';')) {
          const colonIdx = decl.indexOf(':');
          if (colonIdx === -1) continue;
          const prop = decl.slice(0, colonIdx).trim().toLowerCase();
          const val = decl.slice(colonIdx + 1).trim().replace(/\s+/g, ' ');
          if (prop && val) declarations[prop] = val;
        }
      }
    }
  }

  parseBlock(withoutComments.length);
  return declarations;
}

describe('root scrollbar-gutter layout stability', () => {
  it('reserves a stable scrollbar gutter on html so expanding/collapsing groups does not shift content horizontally', () => {
    const htmlDecls = getRuleDeclarations(indexCss, 'html');

    // Must be `stable` (not `stable both-edges`, which would add a blank gutter left of the sidebar).
    expect(htmlDecls['scrollbar-gutter']).toBe('stable');
    // Gutter paints with the html canvas background so it stays invisible when no scrollbar is needed.
    expect(htmlDecls['background-color']).toBe('var(--canvas)');
    // Avoid forcing a permanent empty scrollbar rail on classic-scrollbar platforms.
    expect(htmlDecls['overflow-y']).not.toBe('scroll');
  });

  it('tints the reserved scrollbar gutter to match open dialog and drawer backdrops', () => {
    expect(dialogSource).toContain('data-slot="dialog-backdrop"');
    expect(dialogSource).toContain('bg-stone-950/32');
    expect(dialogSource).toContain('dark:bg-black/55');

    expect(drawerSource).toContain('data-slot="drawer-backdrop"');
    expect(drawerSource).toContain('bg-black/32');

    const lightDialogGutter = getRuleDeclarations(
      indexCss,
      "html:has([data-slot='dialog-backdrop'][data-open])",
    );
    const darkDialogGutter = getRuleDeclarations(
      indexCss,
      "html.dark:has([data-slot='dialog-backdrop'][data-open])",
    );
    const drawerGutter = getRuleDeclarations(
      indexCss,
      "html:has([data-slot='drawer-backdrop'][data-open])",
    );

    expect(lightDialogGutter['background-color']).toBe(
      'color-mix(in srgb, var(--color-stone-950) 32%, var(--canvas))',
    );
    expect(darkDialogGutter['background-color']).toBe(
      'color-mix(in srgb, black 55%, var(--canvas))',
    );
    expect(drawerGutter['background-color']).toBe(
      'color-mix(in srgb, black 32%, var(--canvas))',
    );
  });
});
