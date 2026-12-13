// Google Cloud access: token, project, region, endpoints.
// Token: google-auth-library (ADC) first, then the gcloud CLI. Project: env GCP_PROJECT, then gcloud config.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GoogleAuth } from 'google-auth-library';

const run = promisify(execFile);
export const REGION = 'asia-south1';
export const LIVE_MODEL = process.env.LIVE_MODEL || 'gemini-3.8-live';
// gemini-3.8-flash is not served in asia-south1 for this project (404, 10 Dec 2026); gemini-3.5-flash is.
export const SCRIBE_MODEL = process.env.SCRIBE_MODEL || 'gemini-3.5-flash';

let cachedToken = null; // { token, expires }
let cachedProject = null;
// On a laptop there is no Google machine identity; asking for one first costs several seconds before it gives up.
// So only a server running on Google Cloud (Cloud Run sets K_SERVICE) tries the library; a laptop goes straight to gcloud.
let libraryFailed = !process.env.K_SERVICE && !process.env.GOOGLE_APPLICATION_CREDENTIALS;

export async function getProject() {
  if (cachedProject) return cachedProject;
  if (process.env.GCP_PROJECT) return (cachedProject = process.env.GCP_PROJECT.trim());
  const { stdout } = await run('gcloud', ['config', 'get-value', 'project'], { timeout: 15000 });
  const p = stdout.trim();
  if (!p || p === '(unset)') throw new Error('No GCP project: set GCP_PROJECT or gcloud config project');
  return (cachedProject = p);
}

async function tokenFromLibrary() {
  const auth = new GoogleAuth({ scopes: ['https://www.googleapis.com/auth/cloud-platform'] });
  const client = await auth.getClient();
  const { token } = await client.getAccessToken();
  if (!token) throw new Error('empty token from google-auth-library');
  return token;
}

async function tokenFromGcloud() {
  const { stdout } = await run('gcloud', ['auth', 'print-access-token'], { timeout: 20000 });
  const t = stdout.trim();
  if (!t) throw new Error('empty token from gcloud');
  return t;
}

export async function getToken() {
  const now = Date.now();
  if (cachedToken && cachedToken.expires > now) return cachedToken.token;
  let token;
  if (!libraryFailed) {
    try {
      token = await tokenFromLibrary();
    } catch {
      libraryFailed = true;
    }
  }
  if (!token) token = await tokenFromGcloud();
  // Access tokens live ~60 min; refresh after 45.
  cachedToken = { token, expires: now + 45 * 60 * 1000 };
  return token;
}

export function liveUrl() {
  return `wss://${REGION}-aiplatform.googleapis.com/ws/google.cloud.aiplatform.v1.LlmBidiService/BidiGenerateContent`;
}

export async function liveModelPath() {
  return `projects/${await getProject()}/locations/${REGION}/publishers/google/models/${LIVE_MODEL}`;
}

export async function generateContentUrl(model = SCRIBE_MODEL) {
  const p = await getProject();
  return `https://${REGION}-aiplatform.googleapis.com/v1/projects/${p}/locations/${REGION}/publishers/google/models/${model}:generateContent`;
}
