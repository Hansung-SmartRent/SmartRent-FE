import { BASE_URL } from '../api/client';

// 앱에서 고를 수 있는 학교 목록. 학교마다 서버를 따로 두고, 고른 학교의 서버 주소와 이메일 주소 규칙을 앱 전체가 여기서 읽는다.
// available이 false인 학교는 목록에 "준비 중"으로만 보이고 고를 수 없다(알파~델타는 자리만 잡아 둔 예시 학교).
export const SCHOOLS = [
  { id: 'hansung', name: '한성대학교', serverUrl: BASE_URL, emailDomains: ['hansung.ac.kr', 'hansung.kr', 'hansung.edu'], logo: require('../assets/schools/hansung.png'), available: true },
  { id: 'alpha', name: '알파대학교', serverUrl: null, emailDomains: [], logo: null, available: false },
  { id: 'bravo', name: '브라보대학교', serverUrl: null, emailDomains: [], logo: null, available: false },
  { id: 'charlie', name: '찰리대학교', serverUrl: null, emailDomains: [], logo: null, available: false },
  { id: 'delta', name: '델타대학교', serverUrl: null, emailDomains: [], logo: null, available: false },
];

// 고를 수 있는 학교만 돌려준다. 준비 중이거나 없는 id면 null
export const findSchool = id => SCHOOLS.find(school => school.id === id && school.available) || null;
// 학교를 고르기 전에 이미 로그인돼 있던 기기(이전 버전에서 올라온 경우)가 쓰는 학교
export const defaultSchool = () => SCHOOLS.find(school => school.available) || null;

// @ 뒤 전체가 그 학교의 이메일 주소 중 하나와 정확히 같아야 한다(대소문자 무시). 학교를 안 골랐으면 항상 false
export function isSchoolEmail(school, email) {
  const parts = String(email || '').trim().toLowerCase().split('@');
  return parts.length === 2 && !!parts[0] && !/\s/.test(parts[0]) && !!school && school.emailDomains.includes(parts[1]);
}
// 입력칸 예시(name@학교주소)
export const emailExample = school => school?.emailDomains?.[0] ? `name@${school.emailDomains[0]}` : '';
// 안내 문구에 넣는 주소 나열(예: hansung.ac.kr, hansung.kr, hansung.edu)
export const emailDomainsText = school => (school?.emailDomains || []).join(', ');
