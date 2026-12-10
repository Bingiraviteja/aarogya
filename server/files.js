// Uploaded and generated files (recordings, reports, PDFs). Disk under DATA_DIR/files, or an in-memory map.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { inMemory } from './config.js';
import { db, filesDir, save, getConsult, onReset } from './store.js';

const mem = new Map();
onReset(() => mem.clear());

const EXT = {
  'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav',
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'application/pdf': 'pdf',
  'video/webm': 'webm',
};

export function extFor(mime, originalName = '') {
  const base = String(mime || '').split(';')[0].trim();
  if (EXT[base]) return EXT[base];
  const m = /\.([a-z0-9]{1,5})$/i.exec(originalName);
  return m ? m[1].toLowerCase() : 'bin';
}

/** Store a buffer; returns {name, url}. kind: 'recording'|'report'|'pdf'|'voice'|'brief'. */
export function saveFile({ buffer, mime, consultId = null, kind = 'file', originalName = '', ownerId = null }) {
  const name = `${kind}-${crypto.randomBytes(8).toString('hex')}.${extFor(mime, originalName)}`;
  const type = String(mime || 'application/octet-stream').split(';')[0];
  if (inMemory()) mem.set(name, buffer);
  else fs.writeFileSync(path.join(filesDir(), name), buffer);
  db.files[name] = { consultId, kind, mime: type, size: buffer.length, ownerId, originalName, createdAt: new Date().toISOString() };
  save();
  return { name, url: `/api/files/${name}` };
}

export function readFile(name) {
  const meta = db.files[name];
  if (!meta) return null;
  let buffer = null;
  if (inMemory()) buffer = mem.get(name) || null;
  else {
    const p = path.join(filesDir(), path.basename(name));
    if (fs.existsSync(p)) buffer = fs.readFileSync(p);
  }
  if (!buffer) return null;
  return { buffer, meta };
}

export function deleteFile(name) {
  delete db.files[name];
  if (inMemory()) mem.delete(name);
  else try { fs.unlinkSync(path.join(filesDir(), path.basename(name))); } catch { /* gone */ }
  save();
}

/** Patients see files of their consults; doctors files of consults assigned to them; owners their own. */
export function canAccess(session, name) {
  const meta = db.files[name];
  if (!meta || !session) return false;
  if (meta.ownerId && meta.ownerId === session.userId) return true;
  if (!meta.consultId) return session.role !== 'desk';
  const c = getConsult(meta.consultId);
  if (!c) return false;
  return c.patientId === session.userId || c.doctorId === session.userId;
}

export function fileNameFromUrl(url) {
  const m = /\/api\/files\/([^?]+)/.exec(url || '');
  return m ? m[1] : null;
}
