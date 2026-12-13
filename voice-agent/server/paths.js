// Where people's data is kept: users, memory, records, session logs, saved nearby answers.
// By default the data/ folder beside this code. A host that keeps its data elsewhere (the phone app keeps it with
// its own store, so it is backed up with it) sets AAROGYA_VOICE_DATA to a folder before loading any of this code.
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

export const DATA = process.env.AAROGYA_VOICE_DATA
  ? resolve(process.env.AAROGYA_VOICE_DATA).replace(/\/+$/, '') + '/'
  : fileURLToPath(new URL('../data/', import.meta.url));
