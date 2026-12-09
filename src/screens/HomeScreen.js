import React, { useCallback, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Banner, BellButton, Button, Lead, Card, Collapse, MoreToggle, Empty, EquipmentImage, ErrorBanner, prefetchImages, prefetchImagesAsync, formatDate, formatRange, formatWhen, Screen, Section, Title, Pill, bookingStatus, Text } from '../design/components';
import { colors as c } from '../design/tokens';
import { AppModal } from '../design/Portal';
import { accountApi, screenProfile, unreadNotifications, updateMe, useAccountQuery } from '../api/accountApi';
import { rentalApi } from '../api/rentalApi';
import { useApp } from '../state/AppProvider';

const loadRenting = () => accountApi.rentals('RENTING');
const loadReserved = () => accountApi.rentals('RESERVED');
const localRental = rental => ({ ...rental, start: rental.startAt, end: rental.endAt });
// 대여 응답에는 사진이 없어서 기자재 목록의 썸네일을 모델 번호로 찾아 붙인다
const loadModels = () => rentalApi.getModels(null);

export default function HomeScreen({ navigation }) {
  const { state, currentUser: sessionUser, policy, run } = useApp();
  const server = Boolean(state.accessToken);
  const accountId = server ? sessionUser.id : null;
  const [monthOffset, setMonthOffset] = useState(0);
  const [moreOpen, setMoreOpen] = useState(false);
  // 달력에서 누른 날(말풍선). 칸과 달력의 화면 위치를 함께 담는다
  const [pop, setPop] = useState(null);
  const gridRef = React.useRef(null), cellRefs = React.useRef({});
  const today = new Date();
  const month = new Date(today.getFullYear(), today.getMonth() + monthOffset, 1);
  const lastOfMonth = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const from = policy.dateKey(month), to = policy.dateKey(lastOfMonth);
  const loadHolidays = useCallback(() => accountApi.holidays(from, to), [from, to]);
  const holidays = useAccountQuery(loadHolidays, accountId);
  const holidaysByDate = new Map((server ? holidays.data || [] : state.holidays).map(day => [day.date, day]));
  const profile = useAccountQuery(accountApi.getMe, accountId);
  const renting = useAccountQuery(loadRenting, accountId);
  const reserved = useAccountQuery(loadReserved, accountId);
  const notifications = useAccountQuery(unreadNotifications, accountId);
  const notices = useAccountQuery(accountApi.notices, accountId);
  const models = useAccountQuery(loadModels, accountId);
  const currentUser = server ? screenProfile(state.user) : sessionUser;
  React.useEffect(() => { if (profile.data) updateMe(run, profile.data); }, [profile.data, run]);
  React.useEffect(() => { if (models.data) prefetchImages(models.data.map(m => m.thumbnailUrl)); }, [models.data]); // 홈이 뜨자마자 기자재 사진을 미리 받아 기기에 저장
  const failed = [profile, renting, reserved, notifications, notices, holidays, models].filter(query => query.error); // 기자재 목록도 다시 불러와야 카드 사진이 돌아온다
  // 처음 열 때는 대여·예약·공지·달력·알림 수를 다 받은 뒤 한 번에 그린다(칸이 하나씩 늦게 생겨 화면이 밀리지 않게). 달을 넘길 때는 그대로 둔다
  const firstReady = React.useRef(false);
  const dataReady = !server || [profile, renting, reserved, notifications, notices, holidays, models].every(query => query.data !== undefined || query.error);
  const [photosReady, setPhotosReady] = useState(!server);
  React.useEffect(() => {
    if (!dataReady || photosReady) return;
    // 대여 중 카드에 보일 사진까지 받은 뒤 그린다(최대 1.5초)
    const ids = new Set((renting.data || []).map(r => r.modelId));
    const urls = (models.data || []).filter(m => ids.has(m.id)).map(m => m.thumbnailUrl);
    prefetchImagesAsync(urls).then(() => setPhotosReady(true));
  }, [dataReady, photosReady, renting.data, models.data]);
  if (!firstReady.current && dataReady && photosReady) firstReady.current = true;
  if (!firstReady.current) return <Screen><Empty title="불러오는 중입니다" icon="time-outline" /></Screen>;
  const modelFor = booking => server ? { name: booking.modelName, thumbnailUrl: (models.data || []).find(model => model.id === booking.modelId)?.thumbnailUrl || null } : state.models.find(model => model.id === booking.modelId);
  const own = server ? [...(renting.data || []), ...(reserved.data || [])].map(localRental) : state.bookings.filter(b => b.userId === currentUser.id);
  const active = own.filter(b => b.status === 'RENTING');
  // 달력 선: 예약·대여가 걸친 날을 이어진 선으로 그린다. 장기 대여는 6개월 내내 이어지므로 예약은 받는 날, 대여 중은 반납일만 짧게 표시한다
  const isLong = b => server ? b.rentalType === 'LONG_TERM' : modelFor(b)?.rentalType === '장기';
  // 선은 이어서 그리고, 반납일(예약은 끝나는 날)에는 날짜 숫자 오른쪽 위에 주황 점 하나를 찍는다(여러 건이 겹쳐도 하나)
  const mine = rent => own.filter(b => ['RESERVED', 'WAITING', 'RENTING'].includes(b.status) && (b.status === 'RENTING') === rent);
  const firstDay = (b, rent) => policy.day(isLong(b) ? (rent ? b.end : b.start) : b.start).getTime(), lastDay = (b, rent) => policy.day(isLong(b) ? (rent ? b.end : b.start) : b.end).getTime();
  const covers = (date, rent) => mine(rent).some(b => firstDay(b, rent) <= date.getTime() && lastDay(b, rent) >= date.getTime());
  const endsOn = (date, rent) => mine(rent).some(b => lastDay(b, rent) === date.getTime());
  const lineOf = (date, rent) => { if (!covers(date, rent)) return null; const prev = new Date(date), next = new Date(date); prev.setDate(prev.getDate() - 1); next.setDate(next.getDate() + 1); const start = !covers(prev, rent), end = !covers(next, rent); return <View style={[s.line, rent ? s.lineRenting : s.lineReserved, start && s.lineStart, end && s.lineEnd]}/>; };
  // 달력 칸을 누르면 그날 항목을 말풍선으로 보여 준다. 항목이 없는 날은 누를 수 없다
  const itemsOn = date => policy.calendarDayItems(own, date, isLong);
  const openDay = d => { const grid = gridRef.current, cell = cellRefs.current[d]; if (!grid || !cell) return; grid.measureInWindow((gx, gy, gw) => cell.measureInWindow((x, y, w, h) => setPop({ d, gx, gw, x, y, w, h }))); };
  // 말풍선 바깥을 눌렀을 때: 누른 곳이 항목 있는 다른 날짜 칸이면 그 날짜로 바꾸고, 아니면 닫는다(칸은 모두 같은 크기라 누른 자리로 날짜를 계산한다)
  const pressOutside = (wx, wy) => {
    if (!pop || !pop.w || !pop.h) return setPop(null);
    const col = Math.floor((wx - pop.gx) / pop.w), row = Math.floor((wy - pop.y) / pop.h), d = pop.d + (col - Math.round((pop.x - pop.gx) / pop.w)) + row * 7;
    if (col < 0 || col > 6 || d < 1 || d > lastOfMonth.getDate() || d === pop.d || (month.getDay() + d - 1) % 7 !== col || !itemsOn(new Date(month.getFullYear(), month.getMonth(), d)).length) return setPop(null);
    setPop({ ...pop, d, x: pop.gx + col * pop.w, y: pop.y + row * pop.h });
  };
  const popItems = pop ? itemsOn(new Date(month.getFullYear(), month.getMonth(), pop.d)) : [];
  const coming = own.filter(b => ['RESERVED', 'WAITING', 'RENTING'].includes(b.status)).sort((a, b) => new Date(a.start) - new Date(b.start));
  const days = Array.from({length: lastOfMonth.getDate()}, (_, i) => i + 1);
  const first = month.getDay();
  const notice = server ? notices.data?.items?.[0] : state.notices[0];
  return <Screen><Title subtitle="필요한 기자재를 찾고, 대여 일정을 확인하세요." right={server ? <Pressable accessibilityRole="button" accessibilityLabel={`알림${notifications.data ? ` ${notifications.data}건 읽지 않음` : ''}`} onPress={()=>navigation.navigate('Notifications')} style={s.arrow}><Ionicons name="notifications-outline" size={24} color={c.ink}/>{notifications.data?<Text style={s.badge}>{notifications.data > 99 ? '99+' : notifications.data}</Text>:null}</Pressable> : <BellButton onPress={() => navigation.navigate('Notifications')} />}>안녕하세요, {currentUser.name}님</Title><ErrorBanner />{[...new Set(failed.map(query=>query.error))].map(message=><Banner key={message} tone="danger" text={message}/>)}{failed.length?<Button title="다시 불러오기" kind="quiet" onPress={()=>failed.forEach(query=>query.reload())}/>:null}
    {currentUser.approval !== 'approved' ? <Card><Text style={s.cardTitle}>{currentUser.approval==='rejected'?'학생증이 반려되었습니다':currentUser.approval==='none'?'학생증 제출이 필요합니다':'승인 대기 중'}</Text><Text style={s.muted}>{currentUser.approval==='rejected'?`반려 사유: ${currentUser.rejectReason||'확인 필요'}`:'관리자 승인 후 대여 신청이 가능합니다.'}</Text>{['rejected','none'].includes(currentUser.approval)?<Button title={currentUser.approval==='none'?'학생증 제출':'학생증 다시 제출'} onPress={()=>navigation.navigate('Resubmit')}/>:null}</Card> : null}
    <Section title="지금 대여 중">{server && renting.data === undefined ? (renting.error ? null : <Lead>대여 내역을 불러오는 중입니다.</Lead>) : active.length ? (active.length === 1 ? <RentingCard booking={active[0]} model={modelFor(active[0])} navigation={navigation} /> : <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.rentingScroll}>{active.map(b => <View key={b.id} style={s.rentingSlide}><RentingCard booking={b} model={modelFor(b)} navigation={navigation} /></View>)}</ScrollView>) : <Card><Empty title="대여 중인 기자재가 없습니다" body="기자재를 찾아 예약해 보세요." /></Card>}</Section>
    <Pressable accessibilityRole="button" accessibilityLabel="기자재 찾기 도우미" onPress={()=>navigation.navigate('Assistant')} android_ripple={{ color: c.softPress }} style={({pressed})=>[s.searchShortcut, pressed && {backgroundColor: c.softPress}]}><Ionicons name="sparkles-outline" size={20} color={c.primary}/><Text style={s.searchPlaceholder}>AI에게 어떤 기자재가 필요한지 물어보세요!</Text></Pressable><Section title="빠른 메뉴"><View style={s.quickRow}>{[['cube-outline','기자재 찾기','List'],['scan-outline','기기 찾기','Scan'],['chatbubble-ellipses-outline','문의하기','Inquiry']].map(([icon, title, route]) => <Pressable key={route} accessibilityRole="button" accessibilityLabel={title} onPress={() => navigation.navigate(route)} android_ripple={{ color: c.softPress }} style={({pressed}) => [s.quick, pressed && {backgroundColor: c.softPress}]}><Ionicons name={icon} size={24} color={c.primary} /><Text style={s.quickText}>{title}</Text></Pressable>)}</View></Section>
    <Section title="내 예약 달력" action={<Pressable accessibilityRole="button" accessibilityLabel="대여 내역 전체 보기" onPress={() => navigation.navigate('Rentals')} android_ripple={{color:c.softPress}} style={({pressed})=>[s.actionTap,pressed&&s.tapped]}><Text style={s.action}>전체 보기</Text></Pressable>}><Card><View style={s.calendarHeader}><Pressable accessibilityLabel="이전 달" onPress={() => { setPop(null); setMonthOffset(v=>v-1); }} android_ripple={{color:c.softPress,borderless:true}} style={({pressed})=>[s.arrow,pressed&&s.tapped]}><Ionicons name="chevron-back" size={20} color={c.ink} /></Pressable><Text style={s.cardTitle}>{month.getFullYear()}년 {month.getMonth()+1}월</Text><Pressable accessibilityLabel="다음 달" onPress={() => { setPop(null); setMonthOffset(v=>v+1); }} android_ripple={{color:c.softPress,borderless:true}} style={({pressed})=>[s.arrow,pressed&&s.tapped]}><Ionicons name="chevron-forward" size={20} color={c.ink} /></Pressable></View><View ref={gridRef} collapsable={false} style={s.calendarGrid}>{['일','월','화','수','목','금','토'].map(d=><Text key={d} style={[s.weekday,(d==='토'||d==='일')&&s.weekendLabel]}>{d}</Text>)}{Array.from({length:first},(_,i)=><View key={'blank'+i} style={s.day}/>)}{days.map(d => { const date = new Date(month.getFullYear(),month.getMonth(),d); const dateKey = policy.dateKey(date); const holiday = holidaysByDate.get(dateKey); const isOpen = holiday?.openOverride === true; const hol = Boolean(holiday) && !isOpen; const weekend = [0, 6].includes(date.getDay()) && !isOpen; const isToday = dateKey === policy.dateKey(today); const count = itemsOn(date).length; return <Pressable key={d} ref={node => { cellRefs.current[d] = node; }} disabled={!count} accessible={count > 0} accessibilityRole={count ? 'button' : undefined} accessibilityLabel={count ? `${month.getMonth()+1}월 ${d}일${holiday ? ` ${holiday.name}` : ''} 일정 ${count}건 보기` : undefined} onPress={() => openDay(d)} style={({pressed}) => [s.day, pressed && s.tapped]}><View style={[s.dayCell, isToday && s.todayCell]}><Text accessibilityLabel={holiday ? `${dateKey} ${holiday.name} ${isOpen ? '운영' : '휴무'}` : undefined} style={[s.dayText, weekend && s.weekendDay, hol && s.holidayDay, isToday && !hol && s.todayText]}>{d}</Text>{endsOn(date, true) || endsOn(date, false) ? <View style={s.dueDot}/> : null}</View>{lineOf(date, true)}{lineOf(date, false)}</Pressable>;})}</View><View style={s.legend}><View style={s.legendItem}><View style={[s.legendLine, s.lineRenting]}/><Text style={s.legendText}>대여 중</Text></View><View style={s.legendItem}><View style={s.legendLine}/><Text style={s.legendText}>예약</Text></View><View style={s.legendItem}><View style={s.legendDot}/><Text style={s.legendText}>반납일</Text></View></View></Card><View>{(() => { const card = b => <Card key={b.id} style={s.bookingCard} onPress={()=>navigation.navigate('RentalDetail',{bookingId:b.id})}><View style={s.row}><Text style={s.cardTitle} numberOfLines={1}>{modelFor(b)?.name}</Text><Pill text={bookingStatus(b).label} tone={bookingStatus(b).tone==='danger'?'danger':b.status==='RENTING'?'good':'neutral'} /></View><Text style={s.muted}>{formatRange(b.start, b.end)}</Text></Card>; return <><View style={s.rowList}>{coming.slice(0,3).map(card)}</View>{coming.length>3?<><Collapse open={moreOpen}><View style={[s.rowList,s.moreList]}>{coming.slice(3).map(card)}</View></Collapse><MoreToggle open={moreOpen} count={coming.length-3} onPress={()=>setMoreOpen(v=>!v)}/></>:null}</>; })()}</View></Section>
    {notice ? <Card><Text style={s.cardTitle}>{notice.title}</Text><Text style={s.muted}>{notice.body}</Text></Card> : null}
    {pop && popItems.length ? <DayPopover pop={pop} items={popItems} modelFor={modelFor} onClose={() => setPop(null)} onOutside={pressOutside} onPick={b => { setPop(null); navigation.navigate('RentalDetail', { bookingId: b.id }); }} /> : null}
  </Screen>;
}
// 달력 말풍선: 누른 칸 바로 아래에 그날 항목을 최대 3줄 보여 준다. 달력 폭 안에서 좌우를 맞추고, 아래 자리가 모자라면 칸 위에 띄운다
const DAY_TAGS = { due: ['반납', 'tagDue', 'tagDueText'], renting: ['대여 중', 'tagRenting', 'tagRentingText'], reserved: ['예약', 'tagReserved', 'tagReservedText'] };
function DayPopover({ pop, items, modelFor, onClose, onOutside, onPick }) {
  const root = React.useRef(null);
  const [frame, setFrame] = useState(null); // 말풍선을 그리는 층의 화면 위치(웹은 휴대폰 상자 안이라 0,0이 아니다)
  const shown = items.slice(0, 3), more = items.length - shown.length;
  const width = Math.min(240, pop.gw), height = 14 + shown.length * 44 + (more > 0 ? 28 : 0);
  const center = pop.x + pop.w / 2, left = Math.max(pop.gx, Math.min(center - width / 2, pop.gx + pop.gw - width));
  const below = !frame || pop.y + pop.h + 4 + height <= frame.y + frame.h - 12;
  const top = below ? pop.y + pop.h + 4 : pop.y - height - 4;
  const tail = Math.max(12, Math.min(center - left - 6, width - 24));
  return <AppModal visible transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
    <View ref={root} collapsable={false} onLayout={() => root.current?.measureInWindow((x, y, w, h) => setFrame({ x, y, w, h }))} style={s.popRoot}>
      <Pressable accessibilityRole="button" accessibilityLabel="닫기" style={s.popRoot} onPress={e => frame ? onOutside(frame.x + e.nativeEvent.locationX, frame.y + e.nativeEvent.locationY) : onClose()} />
      {frame ? <View accessibilityViewIsModal style={[s.pop, { left: left - frame.x, top: top - frame.y, width }]}>
        <View style={[s.popTail, below ? s.popTailUp : s.popTailDown, { left: tail }]} />
        {shown.map(({ booking, tag }) => { const model = modelFor(booking); const [label, box, text] = DAY_TAGS[tag]; return <Pressable key={booking.id} accessibilityRole="button" accessibilityLabel={`${model?.name || '기자재'} ${label} 대여 상세 보기`} onPress={() => onPick(booking)} android_ripple={{ color: c.softPress }} style={({ pressed }) => [s.popRow, pressed && s.tapped]}>
          <EquipmentImage model={model} uri={model?.thumbnailUrl || undefined} style={s.popImage} />
          <Text style={s.popName} numberOfLines={1}>{model?.name || '기자재'}</Text>
          <View style={[s.popTag, s[box]]}><Text style={[s.popTagText, s[text]]}>{label}</Text></View>
        </Pressable>; })}
        {more > 0 ? <View style={s.popMore}><Text style={s.popMoreText}>외 {more}건</Text></View> : null}
      </View> : null}
    </View>
  </AppModal>;
}
function RentingCard({ booking, model, navigation }) {
  return <Card accessibilityLabel={`${model?.name || '기자재'} 대여 상세 보기`} onPress={() => navigation.navigate('RentalDetail', { bookingId: booking.id })}>
    <View style={s.rentingTop}><EquipmentImage model={model} uri={model?.thumbnailUrl || undefined} style={s.rentingImage} /><View style={s.flex}><View style={s.row}><Text style={s.cardTitle} numberOfLines={2}>{model?.name}</Text><Pill text={bookingStatus(booking).label} tone={bookingStatus(booking).tone==='danger'?'danger':'good'} /></View><Text style={s.muted}>반납 예정 {formatWhen(booking,'end')}</Text></View></View>
    <Text style={s.action}>대여 상세 보기</Text>
  </Card>;
}
const s = StyleSheet.create({popRoot:{position:'absolute',top:0,left:0,right:0,bottom:0},pop:{position:'absolute',backgroundColor:c.surface,borderRadius:12,borderWidth:1,borderColor:c.border,padding:6,shadowColor:c.shadow,shadowOpacity:0.14,shadowRadius:14,shadowOffset:{width:0,height:6},elevation:Platform.OS==='android'?0:6},popTail:{position:'absolute',width:12,height:12,backgroundColor:c.surface,borderColor:c.border,transform:[{rotate:'45deg'}]},popTailUp:{top:-7,borderLeftWidth:1,borderTopWidth:1},popTailDown:{bottom:-7,borderRightWidth:1,borderBottomWidth:1},popRow:{height:44,flexDirection:'row',alignItems:'center',gap:8,paddingHorizontal:6,borderRadius:8},popImage:{width:28,height:28,borderRadius:6},popName:{flex:1,fontSize:13,fontWeight:'600',color:c.ink},popTag:{paddingHorizontal:8,paddingVertical:3,borderRadius:999},popTagText:{fontSize:11,fontWeight:'700'},tagDue:{backgroundColor:c.orangeSoft},tagDueText:{color:c.orange},tagRenting:{backgroundColor:c.successSoft},tagRentingText:{color:c.success},tagReserved:{backgroundColor:c.soft},tagReservedText:{color:c.primary},popMore:{height:28,alignItems:'center',justifyContent:'center'},popMoreText:{fontSize:12,color:c.muted},badge:{position:'absolute',right:4,top:0,color:c.danger,fontSize:12,fontWeight:'700'},moreList:{paddingTop:8}, tapped: { backgroundColor: c.softPress, borderRadius: 8 },flex:{flex:1},rentingScroll:{paddingRight: 4},rentingSlide:{width:290,marginRight: 12},rentingTop:{flexDirection:'row',alignItems:'center',gap: 12,marginBottom: 4},rentingImage:{width:72,height:72},row:{flexDirection:'row',justifyContent:'space-between',gap: 8,alignItems:'center'},cardTitle:{fontSize:16,fontWeight:'700',color:c.ink,flexShrink:1},muted:{color:c.muted,fontSize:13,marginTop: 8,lineHeight:19},quickRow:{flexDirection:'row',gap: 8},quick:{flex:1,minHeight:86,borderRadius:14,borderWidth:1,borderColor:c.border,backgroundColor:c.surface,alignItems:'center',justifyContent:'center'},quickText:{fontSize:12,fontWeight:'700',color:c.ink,marginTop: 8},action:{color:c.primary,fontWeight:'700',fontSize:13},actionTap:{minHeight:44,justifyContent:'center'},calendarHeader:{flexDirection:'row',justifyContent:'space-between',alignItems:'center',marginBottom: 16},arrow:{width:44,height:44,alignItems:'center',justifyContent:'center'},calendarGrid:{flexDirection:'row',flexWrap:'wrap'},weekday:{width:'14.285%',textAlign:'center',fontSize:12,color:c.muted,marginBottom: 8},day:{width:'14.285%',height:44,alignItems:'center',paddingTop:3},dayText:{fontSize:13,color:c.ink},markedDay:{fontWeight:'800',color:c.primary},dayCell:{width:32,height:32,borderRadius:16,alignItems:'center',justifyContent:'center',borderWidth:2,borderColor:'transparent'},todayCell:{backgroundColor:c.soft,borderRadius:10},todayText:{color:c.primary,fontWeight:'800'},holidayDay:{color:c.danger,fontWeight:'700'},weekendDay:{color:'#CBD5E1'},weekendLabel:{color:'#CBD5E1'},line:{position:'absolute',left:0,right:0,height:3,backgroundColor:c.primary},lineReserved:{bottom:7},lineRenting:{bottom:2,backgroundColor:c.rentingDot},lineStart:{left:'22%',borderTopLeftRadius:2,borderBottomLeftRadius:2},lineEnd:{right:'22%',borderTopRightRadius:2,borderBottomRightRadius:2},dueDot:{position:'absolute',top:4,right:4,width:5,height:5,borderRadius:2.5,backgroundColor:c.dueDot},legendDot:{width:6,height:6,borderRadius:3,backgroundColor:c.dueDot},legend:{flexDirection:'row',justifyContent:'flex-end',gap:12,marginTop:4},legendItem:{flexDirection:'row',alignItems:'center',gap:6},legendLine:{width:16,height:3,borderRadius:2,backgroundColor:c.primary},legendText:{fontSize:12,color:c.muted},rentingDay:{color:c.success},bookingCard:{padding: 12,gap: 4},rowList:{gap: 8},searchShortcut:{minHeight:50,backgroundColor:c.surface,borderColor:c.border,borderWidth:1,borderRadius:12,flexDirection:'row',alignItems:'center',gap: 8,paddingHorizontal: 16},searchPlaceholder:{color:c.muted,fontSize:14}});
