import React, {useCallback, useState} from 'react';
import { Alert, Platform, StyleSheet, View, Pressable } from 'react-native';
import { Banner, Button, Card, Empty, Field, formatDate, Lead, LinkRow, List, SwitchRow, Pill, Screen, Section, Title, Text, Avatar, Sheet } from '../design/components';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import {colors as c} from '../design/tokens';
import {accountApi, apiError, screenProfile, updateMe, useAccountQuery} from '../api/accountApi';
import { notificationDestination } from '../state/notificationDestination';
import {useApp} from '../state/AppProvider';
function RequestScreen({ type }) {
  const { state, currentUser, run, policy } = useApp();
  const [title, setTitle] = useState(''), [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const inquiry = type === 'inquiry';
  const key = inquiry ? 'inquiries' : 'purchases';
  const resource = inquiry ? 'inquiries' : 'purchase-requests';
  const label = inquiry ? '문의' : '구매 요청';
  const server = Boolean(state.accessToken);
  const load = useCallback(() => accountApi.listRequests(resource), [resource]);
  const query = useAccountQuery(load, server ? currentUser.id : null);
  const list = server ? query.data : state[key].filter(item => item.userId === currentUser.id);
  const submit = async () => {
    if (busy) return;
    const payload = { title: title.trim(), body: body.trim() };
    if (!payload.title || !payload.body) { Alert.alert('제목과 내용을 입력해 주세요'); return; }
    if (server) {
      setBusy(true);
      try { await accountApi.createRequest(resource, payload); query.reload(); }
      catch (error) { Alert.alert('제출 실패', apiError(error)); return; }
      finally { setBusy(false); }
    } else {
      run(previous => {
        const next = policy.clone(previous);
        const item = { ...payload, id: policy.id(key), userId: currentUser.id, response: '', createdAt: new Date().toISOString() };
        next[key] = [item, ...next[key]];
        policy.notifyAdmins(next, `${label} 접수`, `${currentUser.name}: ${item.title}`, 'REQUEST', item.id);
        return next;
      });
    }
    setTitle(''); setBody('');
    Alert.alert(`${label} 접수 완료`, '관리자가 확인 후 답변을 등록합니다.');
  };
  return <Screen>
    <Lead>관리자 답변은 접수 후 이 화면에서 확인할 수 있습니다.</Lead>
    <Field label="제목" value={title} onChangeText={setTitle} placeholder={`${label} 제목`}/>
    <Field label="내용" value={body} onChangeText={setBody} multiline placeholder="자세한 내용을 입력해 주세요"/>
    <Button title={`${label} 제출`} disabled={busy} onPress={submit}/>
    <Section title={`내 ${label} 내역`}>
      {server ? <QueryStatus query={query}/> : null}
      <View style={s.rowList}>
        {list?.map(item => <Card key={item.id} style={s.card}>
          <View style={s.reqHead}><Text style={s.heading}>{item.title}</Text><Pill text={item.response ? '답변 완료' : '답변 대기'} tone={item.response ? 'good' : 'warn'}/></View>
          <Text style={s.meta}>{formatDate(item.createdAt)}</Text><Text style={s.reqBody}>{item.body}</Text>
          {item.response ? <Banner text={`답변: ${item.response}`}/> : null}
        </Card>)}
        {list?.length === 0 ? <Empty title={`접수한 ${label} 내역이 없습니다`}/> : null}
      </View>
    </Section>
  </Screen>;
}
export function InquiryScreen(props) { return <RequestScreen {...props} type="inquiry"/>; }
export function PurchaseScreen(props) { return <RequestScreen {...props} type="purchase"/>; }
function DemoNotificationsScreen({navigation}){const{state,currentUser,run}=useApp();const list=state.notifications.filter(n=>n.userId===currentUser.id);const unread=list.filter(n=>!n.read).length;
  const read=ids=>run(x=>({...x,notifications:x.notifications.map(z=>ids.includes(z.id)?{...z,read:true}:z)}));
  const open=n=>{read([n.id]);
    if(n.kind==='DAMAGE_REPORT'&&state.bookings.some(b=>b.id===n.relatedId))return navigation.navigate('AdminHandoff',{bookingId:n.relatedId});
    if(n.kind==='REQUEST')return navigation.navigate('AdminRequests',{type:state.purchases.some(x=>x.id===n.relatedId)?'purchases':'inquiries'});
    if(n.kind==='WARNING'&&currentUser.role==='student')return navigation.navigate('Warnings');
    if(currentUser.role==='student'&&state.bookings.some(b=>b.id===n.relatedId&&b.userId===currentUser.id))return navigation.navigate('RentalDetail',{bookingId:n.relatedId});
    const app=currentUser.role==='student'?state.bookings.filter(b=>b.applicationId===n.relatedId&&b.userId===currentUser.id):[]; // 예약 신청 완료 알림은 신청 번호를 가리킨다. 한 건이면 상세로, 여러 건이면 그 신청의 예약만 모아 보여 준다
    if(app.length===1)return navigation.navigate('RentalDetail',{bookingId:app[0].id});
    if(app.length>1)return navigation.navigate('Main',{screen:'Rentals',params:{applicationId:n.relatedId}});};
  return <Screen>{unread?<Button title={`모두 읽음 (${unread})`} kind="quiet" compact onPress={()=>read(list.map(n=>n.id))}/>:null}<View style={s.rowList}>{list.length?list.map(n=><Card key={n.id} style={[s.card,!n.read&&s.unread]} accessibilityLabel={n.title} onPress={()=>open(n)}><View style={s.reqHead}><Text style={s.heading}>{n.title}</Text>{!n.read?<View style={s.dot}/>:null}</View><Text style={s.reqBody}>{n.body}</Text><Text style={s.meta}>{formatDate(n.createdAt)}</Text></Card>):<Empty title="알림이 없습니다" icon="notifications-outline"/>}</View></Screen>}
function DemoNotificationSettingsScreen(){const{state,currentUser,run}=useApp();const enabled=state.settings[currentUser.id]?.due!==false;return <Screen><Banner text="취소, 미수령, 즉시 반납 알림은 알림함에 항상 기록됩니다."/><List><SwitchRow title="반납 예정 알림" subtitle={enabled?'켜짐 · 당일 15분 전 / 여러 날 하루 전 / 장기 일주일 전':'꺼짐'} value={enabled} onValueChange={v=>run(s=>({...s,settings:{...s.settings,[currentUser.id]:{due:v}}}))}/></List></Screen>}
function DemoWarningsScreen(){const{state,currentUser,policy}=useApp();const warnings=state.warnings.filter(w=>w.userId===currentUser.id);const active=policy.activeWarnings(state,currentUser.id);return <Screen><Banner text={`현재 유효 경고 ${active.length}회 · 3회부터 이용 정지`}/>{currentUser.suspendedUntilReturn?<Banner tone="danger" text="보유 기기를 모두 반납하면 6개월 이용 정지가 시작됩니다."/>:currentUser.suspendedUntil?<Banner tone="danger" text={`이용 정지 해제 예정: ${formatDate(currentUser.suspendedUntil)}`}/>:null}<View style={s.rowList}>{warnings.length?warnings.map(w=>{const booking=state.bookings.find(b=>b.id===w.bookingId),model=state.models.find(m=>m.id===booking?.modelId),isActive=active.some(x=>x.id===w.id);return <Card key={w.id} style={s.card}><Text style={s.heading}>{w.kind==='NO_SHOW'?'예약 미수령':w.kind==='DAMAGE'?'기기 훼손':'반납 연체'} · {isActive?'유효':w.revokedAt?'철회됨':'만료됨'}</Text><Text style={s.meta}>{model?.name||'종료된 기록'} · {formatDate(w.createdAt)}</Text>{w.expiresAt?<Text style={s.meta}>경고 만료: {formatDate(w.expiresAt)}</Text>:null}{w.revokeReason?<Text style={s.body}>철회 사유: {w.revokeReason}</Text>:null}</Card>}):<Empty title="경고 내역이 없습니다"/>}</View></Screen>}
export function ProfileScreen({navigation}){const{state,currentUser: sessionUser,run}=useApp();const server=Boolean(state.accessToken);const query=useAccountQuery(accountApi.getMe,server?sessionUser.id:null);const currentUser=server?screenProfile(state.user):sessionUser;React.useEffect(()=>{if(query.data)updateMe(run,query.data);},[query.data,run]);const[sheet,setSheet]=useState(false);const rows=[['이름',currentUser.name],...(currentUser.studentNumber?[['학번',currentUser.studentNumber]]:[]),['학교 이메일',currentUser.email]];
  const setPhoto=async asset=>{if(server){try{updateMe(run,asset?await accountApi.profileImage(asset):await accountApi.deleteProfileImage());}catch(error){Alert.alert('프로필 사진 변경 실패',apiError(error));}return;}const uri=asset?.uri||null;run(x=>({...x,users:x.users.map(u=>u.id===currentUser.id?{...u,avatarUri:uri}:u)}));};
  const pick=async from=>{setSheet(false);await new Promise(r=>setTimeout(r,350));try{if(from==='camera'&&Platform.OS==='web'){Alert.alert('카메라를 열 수 없습니다', '카메라는 휴대폰 앱에서 사용할 수 있습니다. 웹에서는 갤러리에서 사진을 선택해 주세요.');return;}if(from==='camera'){const perm=await ImagePicker.requestCameraPermissionsAsync();if(!perm.granted){Alert.alert('카메라 권한이 필요합니다','설정에서 카메라 사용을 허용해 주세요.');return;}}const opts={mediaTypes:['images'],allowsEditing:true,aspect:[1,1],quality:0.7};const res=from==='camera'?await ImagePicker.launchCameraAsync(opts):await ImagePicker.launchImageLibraryAsync(opts);if(!res.canceled&&res.assets?.[0]?.uri)await setPhoto(res.assets[0]);}catch(e){Alert.alert(from==='camera'?'카메라를 열 수 없습니다':'사진을 불러올 수 없습니다',from==='camera'?'이 기기에서는 카메라를 쓸 수 없습니다. 앨범에서 골라 주세요.':String(e?.message||e))}};
  return <Screen>
    {server?<QueryStatus query={query}/>:null}
    <View style={s.profileTop}><Pressable accessibilityRole="button" accessibilityLabel="프로필 사진 바꾸기" onPress={()=>setSheet(true)} style={({pressed})=>pressed&&{opacity:0.8}}><Avatar user={currentUser} size={104}/><View style={s.camBadge}><Ionicons name="camera" size={16} color="#fff"/></View></Pressable><Text style={s.profileName}>{currentUser.name}</Text><Text style={s.meta}>{currentUser.role==='admin'?'관리자':currentUser.studentNumber}</Text></View>
    {currentUser.role==='admin'?null:<Banner text="이름과 학번은 관리자만 변경할 수 있습니다."/>}<Card>{rows.map(([label,value])=><View key={label} style={s.infoRow}><Text style={s.infoLabel}>{label}</Text><Text style={s.infoValue}>{value}</Text></View>)}</Card><List><LinkRow title="학교 이메일 변경" onPress={()=>navigation.navigate('EmailChange')}/><LinkRow title="비밀번호 변경" onPress={()=>navigation.navigate('Password')}/></List>
    <Sheet visible={sheet} onClose={()=>setSheet(false)} title="프로필 사진">
      <Button title="카메라로 찍기" icon="camera-outline" kind="secondary" onPress={()=>pick('camera')}/>
      <Button title="앨범에서 고르기" icon="images-outline" kind="secondary" onPress={()=>pick('library')}/>
      {currentUser.avatarUri?<Button title="기본 이미지로" kind="quiet" onPress={()=>{setSheet(false);setPhoto(null)}}/>:null}
    </Sheet>
  </Screen>}
function DemoEmailChangeScreen({navigation}){const{state,currentUser,run,policy}=useApp();const[email,setEmail]=useState(''),[sent,setSent]=useState(null),[code,setCode]=useState('');const valid=x=>/^[^\s@]+@(?:hansung\.ac\.kr|hansung\.kr|hansung\.edu)$/i.test(x.trim());const send=()=>{const normalized=email.trim().toLowerCase();if(!valid(normalized)||state.users.some(u=>u.email?.toLowerCase()===normalized)){Alert.alert('새 학교 이메일을 확인해 주세요');return;}setSent({email:normalized,code:String(Math.floor(100000+Math.random()*900000)),at:Date.now()})};const save=()=>{if(/만료/.test(policy.demoOtpError(sent,email,code)||'')){Alert.alert('인증 코드가 만료되었습니다','코드를 다시 받아 주세요.');return;}if(!policy.validDemoOtp(sent,email,code)){Alert.alert('인증 코드를 확인해 주세요');return;}run(s=>({...s,users:s.users.map(u=>u.id===currentUser.id?{...u,email:sent.email}:u)}));Alert.alert('이메일 변경 완료');navigation.goBack()};return <Screen><Banner text="확인 코드는 화면에 표시됩니다. 5분 안에 입력해 주세요."/><Text style={s.meta}>현재 주소: {currentUser.email}</Text><Field label="새 학교 이메일" value={email} onChangeText={setEmail} keyboardType="email-address"/><Button title="인증 코드 발급·재발급" kind="secondary" onPress={send}/>{sent?<><View style={s.sent}><Text style={s.sentTitle}>학교 이메일로 인증 코드를 보냈습니다</Text><Text style={s.sentMeta}>5분 안에 입력해 주세요</Text></View><Field label="6자리 코드" note={`예시 코드: ${sent.code}`} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6}/><Button title="이메일 변경" onPress={save}/></>:null}</Screen>}
const s=StyleSheet.create({card:{padding: 12,gap: 4},rowList:{gap: 8},unread:{borderColor:c.primary},heading:{fontSize:15,fontWeight:'700',color:c.ink},meta:{fontSize:12,color:c.muted},body:{fontSize:13,color:c.ink,lineHeight:20,marginVertical: 12},sent:{backgroundColor:c.soft,borderRadius:12,padding: 12,gap: 4},sentTitle:{fontSize:14,fontWeight:'700',color:c.ink},sentMeta:{fontSize:13,color:c.muted},sentCode:{fontSize:12,color:c.muted},dot:{width:8,height:8,borderRadius:4,backgroundColor:c.danger},reqHead:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap: 8},reqBody:{fontSize:14,color:c.ink,lineHeight:21},profileTop:{alignItems:'center',gap: 8,paddingVertical: 8},camBadge:{position:'absolute',right:0,bottom:0,width:32,height:32,borderRadius:16,backgroundColor:c.primary,alignItems:'center',justifyContent:'center',borderWidth:3,borderColor:c.bg},profileName:{fontSize:20,fontWeight:'800',color:c.ink,marginTop: 4},infoRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap: 12},infoLabel:{fontSize:13,color:c.muted},infoValue:{fontSize:14,color:c.ink,fontWeight:'600',flexShrink:1,textAlign:'right'}});

function QueryStatus({ query }) {
  if (query.error) return <><Banner tone="danger" text={query.error}/><Button title="다시 불러오기" kind="quiet" onPress={query.reload}/></>;
  return query.data === undefined ? <Lead>불러오는 중입니다.</Lead> : null;
}

// 서버 경고 알림 본문은 'NO_SHOW 경고가 부여되었습니다.'처럼 영어 종류를 그대로 넣는다. 한글로 바꿔 보인다
const WARNING_WORDS = { LATE: '반납 연체', NO_SHOW: '예약 미수령', DAMAGE: '기기 훼손' };
const noticeBody = body => String(body ?? '').replace(/\b(LATE|NO_SHOW|DAMAGE)(?= 경고)/g, w => WARNING_WORDS[w]);
export function NotificationsScreen(props) {
  const { state } = useApp();
  return state.accessToken ? <ServerNotificationsScreen {...props}/> : <DemoNotificationsScreen {...props}/>;
}

function ServerNotificationsScreen({ navigation }) {
  const { currentUser } = useApp();
  const [page, setPage] = useState(0), [busy, setBusy] = useState(false);
  const load = useCallback(() => accountApi.notifications(page), [page]);
  const query = useAccountQuery(load, currentUser.id);
  const open = async notification => {
    if (busy) return;
    setBusy(true);
    try {
      if (!notification) { await accountApi.readAll(); query.reload(); return; }
      if (!notification.read) { await accountApi.read(notification.id); query.reload(); }
      const destination = notificationDestination(currentUser.role, notification);
      if (destination?.screen === 'AdminRequests') {
        navigation.push(destination.screen, destination.params);
      } else if (destination) {
        navigation.navigate(destination.screen, destination.params);
      }
    } catch (error) { Alert.alert('알림 읽음 처리 실패', apiError(error)); }
    finally { setBusy(false); }
  };
  return <Screen>
    <QueryStatus query={query}/>
    {query.data ? <>
      {query.data.items.some(item=>!item.read)||query.data.page.totalPages>1?<Button title="모두 읽음" kind="quiet" compact disabled={busy} onPress={()=>open(null)}/>:null}
      {query.data.items.map(item=><Card key={item.id} style={[s.card,!item.read&&s.unread]} onPress={()=>open(item)}>
        <View style={s.reqHead}><Text style={s.heading}>{item.title}</Text>{!item.read?<View style={s.dot}/>:null}</View>
        <Text style={s.reqBody}>{noticeBody(item.body)}</Text><Text style={s.meta}>{formatDate(item.createdAt)}</Text>
      </Card>)}
      {!query.data.items.length?<Empty title="알림이 없습니다"/>:null}
      {page>0?<Button title="이전 페이지" kind="secondary" onPress={()=>setPage(value=>value-1)}/>:null}
      {page+1<query.data.page.totalPages?<Button title="다음 페이지" kind="secondary" onPress={()=>setPage(value=>value+1)}/>:null}
    </>:null}
  </Screen>;
}

export function NotificationSettingsScreen() {
  const { state } = useApp();
  return state.accessToken ? <ServerNotificationSettingsScreen/> : <DemoNotificationSettingsScreen/>;
}

function ServerNotificationSettingsScreen() {
  const { currentUser } = useApp();
  const query = useAccountQuery(accountApi.settings, currentUser.id);
  const [busy, setBusy] = useState(false);
  const change = async value => {
    if (busy) return;
    setBusy(true);
    try { await accountApi.changeSettings(value); query.reload(); }
    catch (error) { Alert.alert('알림 설정 변경 실패', apiError(error)); }
    finally { setBusy(false); }
  };
  return <Screen><QueryStatus query={query}/>{query.data ? <List><SwitchRow title="반납 예정 알림" value={query.data.dueEnabled} onValueChange={change}/></List> : null}</Screen>;
}

export function WarningsScreen() {
  const { state } = useApp();
  return state.accessToken ? <ServerWarningsScreen/> : <DemoWarningsScreen/>;
}

function ServerWarningsScreen() {
  const { currentUser } = useApp();
  const query = useAccountQuery(accountApi.warnings, currentUser.id);
  const data = query.data;
  const kinds = { NO_SHOW: '예약 미수령', DAMAGE: '기기 훼손', LATE: '반납 연체' };
  return <Screen><QueryStatus query={query}/>{data?<>
    <Banner text={`현재 유효 경고 ${data.activeCount}회 · 3회부터 이용 정지`}/>
    {data.suspension?.untilReturn ? <Banner tone="danger" text="보유 기기를 모두 반납하면 6개월 이용 정지가 시작됩니다."/> :
      data.suspension?.until ? <Banner tone="danger" text={`이용 정지 해제 예정: ${formatDate(data.suspension.until)}`}/> : null}
    {data.items.map(item=><Card key={item.id} style={s.card}>
      <Text style={s.heading}>{kinds[item.kind] || item.kind} · {item.revokedAt?'철회됨':item.expiresAt && Date.parse(item.expiresAt)<=Date.now()?'만료됨':'유효'}</Text>
      <Text style={s.meta}>{item.modelName || '종료된 기록'} · {formatDate(item.createdAt)}</Text>
      {item.expiresAt?<Text style={s.meta}>경고 만료: {formatDate(item.expiresAt)}</Text>:null}
      {item.revokeReason?<Text style={s.body}>철회 사유: {item.revokeReason}</Text>:null}
    </Card>)}
    {!data.items.length?<Empty title="경고 내역이 없습니다"/>:null}
  </>:null}</Screen>;
}

export function EmailChangeScreen(props) {
  const { state } = useApp();
  return state.accessToken ? <ServerEmailChangeScreen {...props}/> : <DemoEmailChangeScreen {...props}/>;
}

function ServerEmailChangeScreen({ navigation }) {
  const { currentUser, run } = useApp();
  const [email, setEmail] = useState(''), [sent, setSent] = useState(null), [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const normalized = email.trim().toLowerCase();
  const send = async () => {
    if (busy) return;
    if (!/^[^\s@]+@(?:hansung\.ac\.kr|hansung\.kr|hansung\.edu)$/i.test(normalized)) { Alert.alert('새 학교 이메일을 확인해 주세요'); return; }
    setBusy(true);
    try { const data = await accountApi.emailCode(normalized, 'EMAIL_CHANGE'); setSent({ email: normalized, expiresAt: data.expiresAt }); setCode(''); }
    catch (error) { Alert.alert('인증 코드 발급 실패', apiError(error)); }
    finally { setBusy(false); }
  };
  const save = async () => {
    if (busy || sent?.email !== normalized || !/^\d{6}$/.test(code)) return;
    setBusy(true);
    try { updateMe(run, await accountApi.changeEmail({ newEmail: normalized, code })); navigation.goBack(); }
    catch (error) { Alert.alert('이메일 변경 실패', apiError(error)); }
    finally { setBusy(false); }
  };
  return <Screen>
    <Text style={s.meta}>현재 주소: {currentUser.email}</Text>
    <Field label="새 학교 이메일" value={email} onChangeText={setEmail} keyboardType="email-address"/>
    <Button title="인증 코드 발급·재발급" kind="secondary" disabled={busy} onPress={send}/>
    {sent?.email === normalized ? <>
      <Field label="6자리 인증 코드" note={`만료 시각 ${new Date(sent.expiresAt).toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul' })}`} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6}/>
      <Button title="이메일 변경" disabled={busy || !/^\d{6}$/.test(code)} onPress={save}/>
    </> : null}
  </Screen>;
}
