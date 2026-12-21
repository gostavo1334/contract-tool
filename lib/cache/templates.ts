import "server-only";
import fs from "fs";
import path from "path";
import { type TagRef } from "@/lib/shared";

export interface TagReferenceData {
  new_template: TagRef[];
  old_template: TagRef[];
}

const templateBufferCache = new Map<string, { buf: Buffer; mtimeMs: number }>();
let tagReferenceCache: TagReferenceData | null = null;

function resolveTemplatePath(filename: string): string {
  const candidates = [
    path.join(process.cwd(), "templates", filename),
    path.join(process.cwd(), "web", "templates", filename),
    path.join(process.cwd(), "..", "templates", filename),
  ];
  for (const p of candidates) {
    if (fs.existsSync(/*turbopackIgnore: true*/ p)) return p;
  }
  throw new Error(`Template not found: ${filename}`);
}

/**
 * Reads and caches a static template file Buffer in process memory.
 * Reloads automatically if the template file changes on disk.
 */
export function getTemplateBuffer(filename: string): Buffer {
  const tplPath = resolveTemplatePath(filename);
  const mtimeMs = fs.statSync(/*turbopackIgnore: true*/ tplPath).mtimeMs;
  const cached = templateBufferCache.get(filename);
  if (cached && cached.mtimeMs === mtimeMs) return cached.buf;

  const buf = fs.readFileSync(/*turbopackIgnore: true*/ tplPath);
  templateBufferCache.set(filename, { buf, mtimeMs });
  return buf;
}

/**
 * Reads and caches `templates/tag_reference.json` in process memory.
 */
export function getTagReference(): TagReferenceData {
  if (tagReferenceCache) return tagReferenceCache;

  const fallback: TagReferenceData = { new_template: [], old_template: [] };
  try {
    const tagPath = path.join(process.cwd(), "templates", "tag_reference.json");
    if (fs.existsSync(/*turbopackIgnore: true*/ tagPath)) {
      tagReferenceCache = JSON.parse(
        fs.readFileSync(/*turbopackIgnore: true*/ tagPath, "utf-8")
      ) as TagReferenceData;
      return tagReferenceCache;
    }
  } catch (e) {
    console.error("Error reading tag_reference.json:", e);
  }
  return fallback;
}
