import React, { useCallback, useRef, useState } from 'react';
import { Alert, AppState, Pressable, StyleSheet, View } from 'react-native';
import { Banner, Button, Card, Field, Lead, Screen, Segmented, StudentIdPicker, Title, Text } from '../design/components';
import { colors as c } from '../design/tokens';
import { useFocusEffect } from '@react-navigation/native';
import { accountApi, apiError, updateMe } from '../api/accountApi';
import { useApp } from '../state/AppProvider';
import { emailDomainsText, emailExample, isSchoolEmail } from '../data/schools';
import { SchoolBadge } from './SchoolScreen';

// 고른 학교의 이메일 주소인지(학교 목록은 src/data/schools.js)
const schoolEmail=(email,school)=>isSchoolEmail(school,email);
export function LoginScreen({navigation}){
 const {login,school}=useApp();
 const [email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false);
 const submit=async()=>{
  if(busy)return;
  if(!email.trim()||!password){Alert.alert('로그인','이메일과 비밀번호를 입력해 주세요.');return;}
  setBusy(true);
  try{await login(email.trim().toLowerCase(),password);setPassword('');}
  catch(error){Alert.alert('로그인 실패',apiError(error));}
  finally{setBusy(false);}
 };
 return <Screen><SchoolBadge school={school} onChange={()=>navigation.navigate('SchoolChange')}/><Lead>학교 계정으로 로그인하세요.</Lead><Card><Field label="학교 이메일" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} placeholder={emailExample(school)}/><Field label="비밀번호" value={password} onChangeText={setPassword} secureTextEntry placeholder="비밀번호"/><Button title={busy?'로그인 중…':'로그인'} disabled={busy} onPress={submit}/></Card><View style={s.links}><Pressable accessibilityRole="button" onPress={()=>navigation.navigate('Signup')} hitSlop={8} style={({pressed})=>[s.link,pressed&&{opacity:0.6}]}><Text style={s.linkText}>회원가입</Text></Pressable><View style={s.linkBar}/><Pressable accessibilityRole="button" onPress={()=>navigation.navigate('Password')} hitSlop={8} style={({pressed})=>[s.link,pressed&&{opacity:0.6}]}><Text style={s.linkText}>비밀번호 찾기</Text></Pressable></View></Screen>;
}
function DemoSignupScreen({navigation,route}){
 const {state,run,policy,school}=useApp();const demoDomain=school?.emailDomains?.[0]||'';const demo=route?.params?.demo?(()=>{let n=1;while(state.users.some(u=>u.email===`new${n}@${demoDomain}`||u.studentNumber===String(2499100+n)))n++;return{email:`new${n}@${demoDomain}`,name:`새학생${n}`,number:String(2499100+n),password:'demo1234'}})():null;const[email,setEmail]=useState(demo?.email||''),[code,setCode]=useState(''),[sent,setSent]=useState(null),[name,setName]=useState(demo?.name||''),[number,setNumber]=useState(demo?.number||''),[password,setPassword]=useState(demo?.password||''),[password2,setPassword2]=useState(demo?.password||''),[photo,setPhoto]=useState(null),[kind,setKind]=useState('student'),[dept,setDept]=useState('');const staff=kind==='staff';
 const send=()=>{if(!schoolEmail(email,school)){Alert.alert('학교 이메일을 확인해 주세요',`${emailDomainsText(school)} 주소를 사용할 수 있습니다.`);return;}setSent({code:String(Math.floor(100000+Math.random()*900000)),at:Date.now(),email:email.trim().toLowerCase()});};
 const submit=()=>{if(/만료/.test(policy.demoOtpError(sent,email,code)||'')){Alert.alert('인증 코드가 만료되었습니다','코드를 다시 받아 주세요.');return;}if(!policy.validDemoOtp(sent,email,code)){Alert.alert('인증 코드를 확인해 주세요','인증 코드가 올바르지 않습니다.');return;}if(staff?(!name.trim()||!dept.trim()||password.length<8):(!name.trim()||!/^[0-9]{7,12}$/.test(number)||password.length<8||!photo)){Alert.alert('필수 정보를 확인해 주세요',staff?'이름, 소속, 8자 이상 비밀번호가 필요합니다.':'이름, 학번 7~12자리, 8자 이상 비밀번호, 학생증 사진이 필요합니다.');return;}if(password!==password2){Alert.alert('비밀번호가 서로 다릅니다','비밀번호 확인 칸에 같은 비밀번호를 입력해 주세요.');return;}if(state.users.some(u=>u.email.toLowerCase()===email.trim().toLowerCase()||(!staff&&u.studentNumber===number))){Alert.alert('중복 정보','이메일 또는 학번이 이미 등록되어 있습니다.');return;}if(staff){const user={id:policy.id('u'),role:'staff',name:name.trim(),department:dept.trim(),email:email.trim().toLowerCase(),password,approval:'pending',requestedAt:new Date().toISOString()};run(s=>{const n={...policy.clone(s),session:user.id};n.users.push(user);n.users.filter(u=>u.role==='admin').forEach(a=>policy.notify(n,a.id,'관리자 권한 요청',`${user.name}(${user.department}) 님이 관리자 권한을 요청했습니다.`,'ACCOUNT'));return n});Alert.alert('관리자 권한 요청 완료','기존 관리자가 승인하면 관리자 화면을 쓸 수 있습니다.',[{text:'확인'}]);return;}const user={id:policy.id('u'),role:'student',name:name.trim(),studentNumber:number,email:email.trim().toLowerCase(),password,approval:'pending',studentIdPhoto:photo};run(s=>policy.restoreRetainedWarnings({...s,users:[...s.users,user],session:user.id},user));Alert.alert('승인 신청 완료','관리자 승인 후 대여를 신청할 수 있습니다.',[{text:'확인'}]);};
 return <Screen><Segmented accessibilityLabel="가입 종류" options={[{value:'student',label:'학생'},{value:'staff',label:'직원(관리자)'}]} value={kind} onChange={setKind}/><Lead>{staff?'학교 이메일 확인 뒤 관리자 권한을 요청합니다. 기존 관리자가 승인하면 관리자 화면을 쓸 수 있습니다.':'학교 이메일 확인과 학생증 제출이 필요합니다.'}</Lead><Field label="학교 이메일" value={email} onChangeText={setEmail} keyboardType="email-address" placeholder={emailExample(school)}/><Button title={sent?'인증 코드 다시 발급':'인증 코드 발급'} kind="secondary" onPress={send}/>{sent?<><View style={s.sent}><Text style={s.sentTitle}>학교 이메일로 인증 코드를 보냈습니다</Text><Text style={s.sentMeta}>5분 안에 입력해 주세요</Text></View><Field label="6자리 인증 코드" note={`예시 코드: ${sent.code}`} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6}/></>:null}<Field label="이름" value={name} onChangeText={setName} placeholder="실명"/>{staff?<Field label="소속" value={dept} onChangeText={setDept} placeholder="예: 공학관 기자재실"/>:<Field label="학번" value={number} onChangeText={setNumber} keyboardType="number-pad" placeholder="7~12자리"/>}<Field label="비밀번호" value={password} onChangeText={setPassword} secureTextEntry placeholder="8자 이상"/><Field label="비밀번호 확인" note={password2&&password!==password2?'비밀번호가 다릅니다':undefined} value={password2} onChangeText={setPassword2} secureTextEntry placeholder="한 번 더 입력"/>{staff?null:<StudentIdPicker value={photo} onChange={setPhoto}/>}<Button title={staff?'관리자 권한 요청':'승인 신청'} onPress={submit}/></Screen>;
}
function DemoPasswordScreen({navigation}){
 const {state,currentUser,run,policy,school}=useApp();const[email,setEmail]=useState(currentUser?.email||''),[newPassword,setNewPassword]=useState(''),[newPassword2,setNewPassword2]=useState(''),[code,setCode]=useState(''),[sent,setSent]=useState(null);
 const send=()=>{if(currentUser&&email.trim().toLowerCase()!==currentUser.email.toLowerCase()){Alert.alert('현재 계정의 이메일을 입력해 주세요');return;}if(!schoolEmail(email,school)||!state.users.some(u=>u.email===email.trim().toLowerCase())){Alert.alert('등록된 학교 이메일을 확인해 주세요');return;}setSent({code:String(Math.floor(100000+Math.random()*900000)),at:Date.now(),email:email.trim().toLowerCase()});};
 const change=()=>{if(/만료/.test(policy.demoOtpError(sent,email,code)||'')){Alert.alert('인증 코드가 만료되었습니다','코드를 다시 받아 주세요.');return;}if(!policy.validDemoOtp(sent,email,code)||newPassword.length<8){Alert.alert('인증 코드 또는 비밀번호를 확인해 주세요');return;}if(newPassword!==newPassword2){Alert.alert('비밀번호가 서로 다릅니다','새 비밀번호 확인 칸에 같은 비밀번호를 입력해 주세요.');return;}run(s=>({...s,users:s.users.map(u=>u.email===email.trim().toLowerCase()?{...u,password:newPassword}:u)}));Alert.alert('변경 완료','비밀번호가 변경되었습니다.',[{text:'확인',onPress:()=>navigation.goBack()}]);};
 return <Screen><Field label="등록된 학교 이메일" value={email} onChangeText={setEmail} keyboardType="email-address"/><Button title="인증 코드 발급" kind="secondary" onPress={send}/>{sent?<><View style={s.sent}><Text style={s.sentTitle}>학교 이메일로 인증 코드를 보냈습니다</Text><Text style={s.sentMeta}>5분 안에 입력해 주세요</Text></View><Field label="인증 코드" note={`예시 코드: ${sent.code}`} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6}/><Field label="새 비밀번호 (8자 이상)" value={newPassword} onChangeText={setNewPassword} secureTextEntry/><Field label="새 비밀번호 확인" note={newPassword2&&newPassword!==newPassword2?'비밀번호가 다릅니다':undefined} value={newPassword2} onChangeText={setNewPassword2} secureTextEntry placeholder="한 번 더 입력"/><Button title="비밀번호 변경" onPress={change}/></>:null}</Screen>;
}
const s=StyleSheet.create({waitHeader:{height:64,marginTop:-12,justifyContent:'center'},waitHeaderText:{fontSize:17,fontWeight:'700',color:c.ink},links:{flexDirection:'row',justifyContent:'center',alignItems:'center',gap:12},link:{minHeight:44,justifyContent:'center',paddingHorizontal:4},linkText:{fontSize:14,fontWeight:'500',color:c.muted},linkBar:{width:1,height:12,backgroundColor:c.border},section:{fontSize:17,color:c.ink,fontWeight:'700',marginTop: 28,marginBottom: 8},hint:{fontSize:12,color:c.muted,marginTop: 12},sent:{backgroundColor:c.soft,borderRadius:12,padding: 12,gap: 4},sentTitle:{fontSize:14,fontWeight:'700',color:c.ink},sentMeta:{fontSize:13,color:c.muted},sentCode:{fontSize:12,color:c.muted}});
function DemoResubmitScreen({navigation}){const{currentUser,run}=useApp();const[photo,setPhoto]=useState(null);if(!currentUser||currentUser.approval!=='rejected')return <Screen><Banner text="반려된 학생 계정에서 다시 제출할 수 있습니다."/></Screen>;return <Screen><Banner tone="warn" text={`반려 사유: ${currentUser.rejectReason||'정보를 다시 확인해 주세요.'}`}/><StudentIdPicker value={photo} onChange={setPhoto}/><Button title="관리자에게 다시 제출" disabled={!photo} onPress={()=>{run(s=>({...s,users:s.users.map(u=>u.id===currentUser.id?{...u,approval:'pending',studentIdPhoto:photo,rejectReason:''}:u)}));Alert.alert('재제출 완료','관리자가 다시 확인한 뒤 승인됩니다.');navigation.goBack();}}/></Screen>}
// 직원이 관리자 권한을 요청한 뒤 기존 관리자가 승인하기 전까지 보는 화면
// 뒤로 갈 곳이 없는 화면이라 기본 제목줄 대신 왼쪽 정렬 제목줄을 직접 그린다(아이폰 기본 제목줄은 제목을 가운데로만 둠)
export function StaffWaitScreen() {
  const { state, currentUser, run, logout } = useApp();
  const server = Boolean(state.accessToken);
  const rejected = currentUser?.approval === 'rejected';
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const focused = useRef(null);
  const pending = useRef(false);
  const signingOut = useRef(false);

  const checkStatus = useCallback(async (load = accountApi.getMe) => {
    const focus = focused.current;
    if (!focus || pending.current || signingOut.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const user = await load();
      if (focused.current !== focus || signingOut.current) return;
      if (user.role === 'ADMIN') {
        await accountApi.refreshSession();
      } else {
        updateMe(run, user);
      }
    } catch (failure) {
      if (focused.current === focus && !signingOut.current) setError(apiError(failure));
    } finally {
      pending.current = false;
      if (focused.current) setBusy(false);
    }
  }, [run]);

  useFocusEffect(useCallback(() => {
    if (!server) return;
    focused.current = {};
    setBusy(pending.current);
    void checkStatus();
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void checkStatus();
    }, 30000);
    const foreground = AppState.addEventListener('change', next => {
      if (next === 'active') void checkStatus();
    });
    return () => {
      focused.current = null;
      clearInterval(interval);
      foreground.remove();
    };
  }, [server, checkStatus]));

  const signOut = async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    try { await logout(); }
    catch (failure) { Alert.alert('로그아웃', apiError(failure)); }
    finally { signingOut.current = false; }
  };

  return <Screen>
    <View style={s.waitHeader}><Text style={s.waitHeaderText}>관리자 권한 요청</Text></View>
    <Title subtitle={[currentUser?.name, currentUser?.department].filter(Boolean).join(' · ')}>{rejected ? '관리자 권한 요청 거절' : '관리자 승인 대기 중'}</Title>
    <Banner tone={rejected ? 'danger' : undefined} text={rejected ? (currentUser?.rejectReason || '기존 관리자가 요청을 거절했습니다.') : '기존 관리자가 요청을 승인하면 다시 로그인하지 않아도 관리자 화면이 열립니다.'}/>
    {error ? <Banner tone="danger" text={error}/> : null}
    {server && rejected ? <Button title="다시 요청하기" disabled={busy} onPress={() => checkStatus(accountApi.requestStaffApproval)}/> : null}
    {server ? <Button title="상태 새로고침" kind="secondary" disabled={busy} onPress={() => checkStatus()}/> : null}
    <Button title="로그아웃" kind="secondary" onPress={signOut}/>
  </Screen>;
}

export function SignupScreen(props) {
  if (props.route?.params?.demo) return <DemoSignupScreen {...props}/>;
  return <ServerSignupScreen/>;
}

function useCode(email, purpose) {
  const { school } = useApp();
  const [sent, setSent] = useState(null);
  const [sending, setSending] = useState(false);
  const normalized = email.trim().toLowerCase();
  const send = async () => {
    if (sending) return;
    if (!schoolEmail(normalized, school)) { Alert.alert('학교 이메일을 확인해 주세요.', school ? `${emailDomainsText(school)} 주소를 사용할 수 있습니다.` : undefined); return; }
    setSending(true);
    try {
      const data = await accountApi.emailCode(normalized, purpose);
      setSent({ email: normalized, expiresAt: data.expiresAt });
    } catch (error) { Alert.alert('인증 코드 발급 실패', apiError(error)); }
    finally { setSending(false); }
  };
  return { sent: sent?.email === normalized ? sent : null, send, sending };
}

function ServerSignupScreen() {
  const [kind, setKind] = useState('student');
  const [department, setDepartment] = useState('');
  const staff = kind === 'staff';
  const [email, setEmail] = useState(''), [code, setCode] = useState('');
  const [name, setName] = useState(''), [studentNumber, setStudentNumber] = useState('');
  const [password, setPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [photo, setPhoto] = useState(null), [busy, setBusy] = useState(false);
  const { sent, send, sending } = useCode(email, 'SIGNUP');
  const signup = async () => {
    if (busy || !sent) return;
    if (!/^\d{6}$/.test(code) || password.length < 8 || password !== confirmation || !name.trim() || (staff ? !department.trim() : !/^\d{7,12}$/.test(studentNumber) || !photo)) {
      Alert.alert('가입 정보를 확인해 주세요.'); return;
    }
    setBusy(true);
    const credentials = { email: sent.email, code, password };
    try {
      if (staff) await accountApi.signupStaff({ ...credentials, name: name.trim(), department: department.trim() });
      else await accountApi.signup(credentials, photo, { name: name.trim(), studentNumber });
    } catch (error) { Alert.alert(staff ? '직원 가입 실패' : '가입 또는 학생증 제출 실패', apiError(error)); }
    finally { setBusy(false); }
  };
  return <Screen>
    <Segmented accessibilityLabel="가입 종류" options={[{value:'student',label:'학생'},{value:'staff',label:'직원(관리자)'}]} value={kind} onChange={next => { if (!busy) setKind(next); }}/>
    <Field label="학교 이메일" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none"/>
    <Button title="인증 코드 발급" onPress={send} disabled={sending || busy} kind="secondary"/>
    {sent ? <Field label="6자리 인증 코드" note={`만료 시각 ${new Date(sent.expiresAt).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul' })}`} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6}/> : null}
    <Field label="이름" value={name} onChangeText={setName} maxLength={staff ? 30 : undefined}/>
    {staff ? <Field label="소속" value={department} onChangeText={setDepartment} maxLength={50} placeholder="예: 공학관 기자재실"/> : <Field label="학번" value={studentNumber} onChangeText={setStudentNumber} keyboardType="number-pad"/>}
    <Field label="비밀번호" value={password} onChangeText={setPassword} maxLength={64} secureTextEntry/>
    <Field label="비밀번호 확인" value={confirmation} onChangeText={setConfirmation} secureTextEntry/>
    {!staff ? <StudentIdPicker value={photo} onChange={setPhoto}/> : null}
    <Button title={staff ? "직원 가입 및 관리자 권한 요청" : "가입 및 학생증 제출"} disabled={!sent || busy} onPress={signup}/>
  </Screen>;
}

export function PasswordScreen(props) {
  const { state, currentUser } = useApp();
  if (!state.accessToken && (currentUser || props.route?.params?.demo)) return <DemoPasswordScreen {...props}/>;
  return <ServerPasswordScreen {...props} accountEmail={state.accessToken ? currentUser?.email : null}/>;
}

function ServerPasswordScreen({ navigation, accountEmail }) {
  const [email, setEmail] = useState(accountEmail || ''), [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState(''), [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const { sent, send, sending } = useCode(accountEmail || email, 'PASSWORD_RESET');
  const save = async () => {
    if (busy || !sent) return;
    if (!/^\d{6}$/.test(code) || newPassword.length < 8 || newPassword !== confirmation) {
      Alert.alert('인증 코드와 새 비밀번호를 확인해 주세요.'); return;
    }
    setBusy(true);
    try {
      if (accountEmail) await accountApi.changePassword({ code, newPassword });
      else await accountApi.resetPassword({ email: sent.email, code, newPassword });
      Alert.alert('비밀번호 변경 완료', accountEmail ? '다음 로그인부터 새 비밀번호를 쓰세요.' : '새 비밀번호로 로그인해 주세요.');
      navigation.goBack();
    } catch (error) { Alert.alert('비밀번호 변경 실패', apiError(error)); }
    finally { setBusy(false); }
  };
  return <Screen>
    {accountEmail ? <Lead>{accountEmail}</Lead> : <Field label="학교 이메일" value={email} onChangeText={setEmail} keyboardType="email-address"/>}
    <Button title="인증 코드 발급" kind="secondary" disabled={sending || busy} onPress={send}/>
    {sent ? <>
      <Field label="6자리 인증 코드" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6}/>
      <Field label="새 비밀번호" value={newPassword} onChangeText={setNewPassword} secureTextEntry/>
      <Field label="새 비밀번호 확인" value={confirmation} onChangeText={setConfirmation} secureTextEntry/>
      <Button title="비밀번호 변경" disabled={busy} onPress={save}/>
    </> : null}
  </Screen>;
}

export function ResubmitScreen(props) {
  const { state } = useApp();
  return state.accessToken ? <ServerResubmitScreen {...props}/> : <DemoResubmitScreen {...props}/>;
}

function ServerResubmitScreen({ navigation }) {
  const { currentUser, run } = useApp();
  const [photo, setPhoto] = useState(null), [busy, setBusy] = useState(false);
  const [name, setName] = useState(currentUser.name || ''), [studentNumber, setStudentNumber] = useState(currentUser.studentNumber || '');
  const submit = async () => {
    if (busy) return;
    setBusy(true);
    try {
      updateMe(run, await accountApi.studentId(photo, { name: name.trim(), studentNumber }));
      navigation.goBack();
    } catch (error) { Alert.alert('학생증 제출 실패', apiError(error)); }
    finally { setBusy(false); }
  };
  return <Screen>
    {currentUser.rejectReason ? <Banner tone="warn" text={currentUser.rejectReason}/> : null}
    <Field label="이름" value={name} onChangeText={setName}/>
    <Field label="학번" value={studentNumber} onChangeText={setStudentNumber} keyboardType="number-pad"/>
    <StudentIdPicker value={photo} onChange={setPhoto}/>
    <Button title="학생증 제출" disabled={!photo || !name.trim() || !/^\d{7,12}$/.test(studentNumber) || busy} onPress={submit}/>
  </Screen>;
}
