import { test, expect } from 'bun:test';
import { handler } from './server';

const gateway = handler({ aidboxUrl: 'http://127.0.0.1:1', authorization: 'Basic test' });
const call = (tag: string, request: object, contentType = 'application/json') =>
  gateway(
    new Request(`http://gateway/api/forms/${tag}`, {
      method: 'POST',
      headers: { 'content-type': contentType },
      body: JSON.stringify(request),
    }),
  );

test('unknown tag is rejected', async () => {
  expect((await call('delete-everything', { url: '/fhir/Patient', method: 'DELETE' })).status).toBe(404);
});

test('tag only allows its own method and path', async () => {
  expect((await call('get-questionnaire', { url: '/fhir/Patient/1', method: 'GET' })).status).toBe(403);
  expect((await call('get-questionnaire', { url: '/fhir/Questionnaire/x', method: 'DELETE' })).status).toBe(403);
  expect((await call('save-response', { url: '/fhir/QuestionnaireResponse/x', method: 'POST' })).status).toBe(403);
  expect((await call('get-response', { url: '/fhir/QuestionnaireResponse/../Patient/1', method: 'GET' })).status).toBe(403);
  expect((await call('populate', { url: '/fhir/Patient/1/$everything', method: 'POST' })).status).toBe(403);
});

test('non-JSON posts are rejected (no cross-site form posts)', async () => {
  expect((await call('get-questionnaire', { url: '/fhir/Questionnaire/x', method: 'GET' }, 'text/plain')).status).toBe(415);
});
