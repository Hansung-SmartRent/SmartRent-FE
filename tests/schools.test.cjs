const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const clientSource = read('src/api/client.js');
// 가서버 빌드 스크립트가 이 줄을 통째로 찾아 로컬 주소로 바꾼다. 글자가 달라지면 빌드가 멈춘다
const BASE_URL_LINE = "export const BASE_URL = 'https://hansung-smartrent.duckdns.org';";
// schools.js는 앱 묶음 도구가 읽는 import·require를 쓴다. 시험에서는 그 두 줄만 값으로 바꿔 읽는다
const IMPORT_LINE = "import { BASE_URL } from '../api/client';";
const LOGO = "require('../assets/schools/hansung.png')";
const source = read('src/data/schools.js');
const modulePromise = import(`data:text/javascript;base64,${Buffer.from(source.replace(IMPORT_LINE, "const BASE_URL = 'https://server.test';").replace(LOGO, "'logo'")).toString('base64')}`);
const clientPromise = import(`data:text/javascript;base64,${Buffer.from(clientSource).toString('base64')}`);

test('school list keeps the agreed order and only Hansung is selectable', async () => {
  const { SCHOOLS, findSchool, defaultSchool } = await modulePromise;
  assert.deepEqual(SCHOOLS.map(s => s.name), ['한성대학교', '알파대학교', '브라보대학교', '찰리대학교', '델타대학교']);
  assert.deepEqual(SCHOOLS.map(s => s.available), [true, false, false, false, false]);
  assert.equal(new Set(SCHOOLS.map(s => s.id)).size, 5);
  assert.equal(findSchool('hansung').name, '한성대학교');
  assert.equal(defaultSchool().id, 'hansung');
  for (const id of ['alpha', 'bravo', 'charlie', 'delta', 'nowhere', null, undefined]) assert.equal(findSchool(id), null);
  for (const s of SCHOOLS.slice(1)) { assert.equal(s.serverUrl, null); assert.equal(s.logo, null); assert.deepEqual(s.emailDomains, []); }
});

test('Hansung uses BASE_URL from client.js as its server and has a logo file', async () => {
  const { findSchool } = await modulePromise;
  assert.equal(source.split(IMPORT_LINE).length, 2);
  assert.match(source, /id: 'hansung'[^\n]*serverUrl: BASE_URL/);
  assert.equal(findSchool('hansung').serverUrl, 'https://server.test');
  assert.equal(findSchool('hansung').logo, 'logo');
  assert.ok(fs.statSync(path.join(__dirname, '../src/assets/schools/hansung.png')).size <= 200 * 1024);
  assert.equal(clientSource.split('\n').filter(line => line === BASE_URL_LINE).length, 1);
});

test('school email check uses the chosen school domains', async () => {
  const { findSchool, isSchoolEmail, emailExample, emailDomainsText } = await modulePromise;
  const hansung = findSchool('hansung');
  for (const email of ['demo@hansung.ac.kr', ' DEMO@Hansung.AC.KR ', 'a@hansung.kr', 'a@hansung.edu']) assert.equal(isSchoolEmail(hansung, email), true, email);
  for (const email of ['a@myhansung.ac.kr', 'a@hansung.ac.kr.example.com', 'a@gmail.com', '@hansung.ac.kr', 'a b@hansung.ac.kr', 'a@b@hansung.ac.kr', '', null]) assert.equal(isSchoolEmail(hansung, email), false, String(email));
  assert.equal(isSchoolEmail(null, 'demo@hansung.ac.kr'), false);
  const other = { emailDomains: ['alpha.ac.kr'] };
  assert.equal(isSchoolEmail(other, 'a@alpha.ac.kr'), true);
  assert.equal(isSchoolEmail(other, 'a@hansung.ac.kr'), false);
  assert.equal(emailExample(hansung), 'name@hansung.ac.kr');
  assert.equal(emailExample(null), '');
  assert.equal(emailDomainsText(hansung), 'hansung.ac.kr, hansung.kr, hansung.edu');
});

test('api client sends requests to the chosen school server and falls back to BASE_URL', async () => {
  const { createApiClient, BASE_URL } = await clientPromise;
  const urls = [];
  let base = 'https://alpha.test';
  const fetchImpl = async url => { urls.push(url); return { ok: true, status: 200, json: async () => ({ success: true, data: {} }) }; };
  const session = { accessToken: 'a', refreshToken: 'r', accessTokenExpiresAt: 20000, user: { id: 1 } };
  const client = createApiClient({ getSession: () => session, saveSession() {}, clearSession() {}, now: () => 10000, fetchImpl, getBaseUrl: () => base });
  await client.request('/api/v1/me');
  base = null;
  await client.request('/api/v1/me');
  const plain = createApiClient({ getSession: () => session, saveSession() {}, clearSession() {}, now: () => 10000, fetchImpl });
  await plain.request('/api/v1/me');
  assert.deepEqual(urls, ['https://alpha.test/api/v1/me', `${BASE_URL}/api/v1/me`, `${BASE_URL}/api/v1/me`]);
});
