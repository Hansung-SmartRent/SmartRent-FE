import React from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Avatar, Banner, Button, Card, ErrorBanner, LinkRow, List, Pill, Screen, Section, Title, confirm, Text } from '../design/components';
import { colors as c } from '../design/tokens';
import { accountApi, apiError, screenProfile, updateMe, useAccountQuery } from '../api/accountApi';
import { useApp } from '../state/AppProvider';

const loadRenting = () => accountApi.rentals('RENTING');
const loadReserved = () => accountApi.rentals('RESERVED');
const approvalLabels = {
  approved: { text: '승인', tone: 'good' },
  pending: { text: '학생증 승인 대기', tone: 'neutral' },
  rejected: { text: '반려', tone: 'orange' },
  none: { text: '학생증 미제출', tone: 'muted' },
};

export default function MyPageScreen({ navigation }) {
  const { state, currentUser: sessionUser, run, logout, policy } = useApp();
  const server = Boolean(state.accessToken);
  const accountId = server ? sessionUser.id : null;
  const query = useAccountQuery(accountApi.getMe, accountId);
  const studentId = sessionUser.role === 'student' ? accountId : null;
  const renting = useAccountQuery(loadRenting, studentId);
  const reserved = useAccountQuery(loadReserved, studentId);
  const currentUser = server ? screenProfile(state.user) : sessionUser;
  const approvalLabel = approvalLabels[currentUser.approval];
  const [withdrawing, setWithdrawing] = React.useState(false);
  React.useEffect(() => { if (query.data) updateMe(run, query.data); }, [query.data, run]);
  const warning = server ? currentUser.activeWarningCount : policy.activeWarnings(state,currentUser.id).length;
  const own = server ? [] : state.bookings.filter(booking => booking.userId === currentUser.id);
  const withdraw = () => {
    if (withdrawing) return;
    if (!server && own.some(booking => policy.HELD.includes(booking.status))) {
      Alert.alert('탈퇴할 수 없습니다', '갖고 있는 기자재를 먼저 반납해 주세요.'); return;
    }
    confirm('회원 탈퇴', '프로필과 미수령 예약을 정리합니다. 경고 이력은 6개월간 보관됩니다.', async () => {
      if (!server) { run(state => policy.withdraw(state,currentUser.id)); return; }
      setWithdrawing(true);
      try { await accountApi.withdraw(); }
      catch (error) { Alert.alert('회원 탈퇴 실패', apiError(error)); }
      finally { setWithdrawing(false); }
    });
  };
  return <Screen><Title subtitle="계정과 알림, 대여 기록을 관리하세요.">마이페이지</Title><ErrorBanner/>{[...new Set([query,renting,reserved].filter(result=>result.error).map(result=>result.error))].map(message=><Banner key={message} tone="danger" text={message}/>)}
    <Card style={s.profile} accessibilityLabel="내 정보" onPress={()=>navigation.navigate('Profile')}><Avatar user={currentUser} size={48}/><View style={s.profileText}><View style={s.nameRow}><Text style={s.name} numberOfLines={1}>{currentUser.name}</Text>{approvalLabel ? <Pill {...approvalLabel}/> : null}</View><Text style={s.meta}>{currentUser.role==='admin'?'관리자':currentUser.studentNumber||currentUser.email}</Text></View><Ionicons name="chevron-forward" size={18} color={c.muted}/></Card>
    {currentUser.role==='student'&&currentUser.approval==='pending'?<Card style={s.approval}><View style={s.approvalHead}><Ionicons name="time-outline" size={20} color={c.primary}/><Text style={s.approvalTitle}>학생증 승인 대기 중</Text></View><Text style={s.approvalText}>관리자가 제출한 학생증을 확인하면 대여를 신청할 수 있습니다. 승인되면 알림으로 알려 드립니다.</Text></Card>:null}
    {currentUser.role==='student'&&currentUser.approval==='rejected'?<Card style={[s.approval,s.approvalRejected]}><View style={s.approvalHead}><Ionicons name="alert-circle-outline" size={20} color={c.orange}/><Text style={s.approvalTitle}>학생증이 반려되었습니다</Text></View><Text style={s.approvalText}>사유: {currentUser.rejectReason||'정보를 다시 확인해 주세요.'}</Text><Button title="학생증 다시 제출" compact onPress={()=>navigation.navigate('Resubmit')}/></Card>:null}
    {currentUser.role==='student'?<Section title="내 이용 현황"><Card style={s.metrics}><View style={s.metric}><Text style={s.metricValue}>{server ? (renting.data?.length ?? '–') : own.filter(b=>policy.HELD.includes(b.status)).length}</Text><Text style={s.metricLabel}>대여 중</Text></View><View style={s.metric}><Text style={s.metricValue}>{server ? (reserved.data?.length ?? '–') : own.filter(b=>b.status==='RESERVED').length}</Text><Text style={s.metricLabel}>예약</Text></View><View style={s.metric}><Text style={s.metricValue}>{warning}</Text><Text style={s.metricLabel}>유효 경고</Text></View></Card></Section>:null}
    {currentUser.role==='student'?<><Section title="이용 내역"><List>{currentUser.role==='student'?<LinkRow title="대여·예약 내역" icon="albums-outline" onPress={()=>navigation.navigate('Rentals')}/>:null}<LinkRow title="알림함" icon="notifications-outline" onPress={()=>navigation.navigate('Notifications')}/>{currentUser.role==='student'?<LinkRow title="경고 내역" icon="alert-circle-outline" onPress={()=>navigation.navigate('Warnings')}/>:null}</List></Section>
    <Section title="고객 지원"><List><LinkRow title="문의하기 · 답변" onPress={()=>navigation.navigate('Inquiry')}/><LinkRow title="기자재 구매 요청" onPress={()=>navigation.navigate('Purchase')}/></List></Section>
    </>:null}<Section title="계정 설정"><List>{currentUser.role==='admin'?<LinkRow title="관리자 관리" onPress={()=>navigation.navigate('AdminStaff')}/>:null}<LinkRow title="학교 이메일 변경" onPress={()=>navigation.navigate('EmailChange')}/>{currentUser.role==='student'?<LinkRow title="알림 설정" onPress={()=>navigation.navigate('NotificationSettings')}/>:null}<LinkRow title="비밀번호 변경" onPress={()=>navigation.navigate('Password')}/><LinkRow title="로그아웃" onPress={()=>logout().catch(error=>Alert.alert('로그아웃',apiError(error)))}/>{currentUser.role==='student'?<LinkRow title="회원 탈퇴" tone="danger" onPress={withdraw}/>:null}</List></Section>
  </Screen>;
}
const s=StyleSheet.create({approval:{gap:8,backgroundColor:c.soft,borderColor:c.soft},approvalRejected:{backgroundColor:c.orangeSoft,borderColor:c.orangeSoft},approvalHead:{flexDirection:'row',alignItems:'center',gap:8},approvalTitle:{fontSize:16,fontWeight:'700',color:c.ink},approvalText:{fontSize:14,lineHeight:21,color:c.muted},profile:{flexDirection:'row',alignItems:'center',gap: 12},avatar:{width:48,height:48,borderRadius:16,backgroundColor:c.soft,alignItems:'center',justifyContent:'center'},avatarText:{fontSize:22,color:c.primary,fontWeight:'800'},profileText:{flex:1},nameRow:{flexDirection:'row',alignItems:'center',gap:8},name:{flexShrink:1,fontSize:18,fontWeight:'800',color:c.ink},meta:{fontSize:13,color:c.muted,marginTop: 4},metrics:{flexDirection:'row',justifyContent:'space-around'},metric:{alignItems:'center'},metricValue:{fontSize:25,color:c.primary,fontWeight:'800'},metricLabel:{fontSize:12,color:c.muted,marginTop: 4}});
