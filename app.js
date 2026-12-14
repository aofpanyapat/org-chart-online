import { initializeApp } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-app.js";
import { getFirestore, doc, getDoc, setDoc, onSnapshot } from "https://www.gstatic.com/firebasejs/12.16.0/firebase-firestore.js";
import { ORIGINAL } from './data/employees.js';
const STORAGE_KEY = 'org-chart-planner-for-org-v3';
const MASTER_DATA_VERSION = 'NEW-ORG-2026-12-14-ADD-05660-05743';
const CLOUD_CONFIG_KEY = 'org-chart-firebase-config-v1';
const CLOUD_COLLECTION = 'org_chart_state';
const FIREBASE_CONFIG = {
  apiKey: "AIzaSyAJz-T6xI2inCAgJ2aUf64vYFU5pioO1FU",
  authDomain: "orgchart-96c18.firebaseapp.com",
  projectId: "orgchart-96c18",
  storageBucket: "orgchart-96c18.firebasestorage.app",
  messagingSenderId: "551290291842",
  appId: "1:551290291842:web:6ef99b3f0f3a3e51d3969b",
  measurementId: "G-PKHLJZ23VK"
};
const firebaseApp = initializeApp(FIREBASE_CONFIG);
const cloudDb = getFirestore(firebaseApp);
const CLIENT_ID = (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));
let unsubscribeCloud = null, lastAppliedUpdatedAt = null, applyingRemoteState = false, cloudSaveTimer = null, cloudConnected = true;
const FLOOR_IMG_1="images/floor/f1-plan.png";
const FLOOR_IMG_2="images/floor/f2-plan.png";
const FLOOR_IMG_3="images/floor/f3-plan.png";
const FLOOR_IMG_4="images/floor/f4-plan.png";

// Registration affects artwork only; saved zone coordinates remain in the original plan space.
const FLOOR_RENDER_DATA = {
  f1:{image:'images/floor/f1-render.webp',left:1.2,top:7.5,width:97.4,height:97.7},
  f2:{image:'images/floor/f2-render.webp',
    left:2.464,top:9.518,width:96.264,height:97.083},
  f3:{image:'images/floor/f3-render.webp',
    left:4.335,top:-0.214,width:96.533,height:102.885},
  f4:{image:'images/floor/f4-render.webp',
    left:1.033,top:10.016,width:96.678,height:99.216}
};
const FLOOR_DATA = [
  { id:'f1', label:'ชั้น 1', sub:'1st Floor Warehouse', image:FLOOR_IMG_1, zones:[
    { id:'f1z1', name:'Z1', x:32, y:56, color:'#f3d9e6' },
    { id:'f1z2', name:'Z2 (Out Bound)', x:41, y:42, color:'#8ecbe8' },
    { id:'f1z3', name:'Z3 (In Bound)', x:56, y:42, color:'#f2a99a' },
    { id:'f1z4', name:'Z4 (คลัง/Support)', x:61, y:68, color:'#8fd9b6' },
    { id:'f1z5', name:'Z5 (Prework)', x:75, y:44, color:'#e9d9a0' },
    { id:'f1z6', name:'Z6 (Out Bound)', x:22, y:50, color:'#8ecbe8' }
  ]},
  { id:'f2', label:'ชั้น 2', sub:'2nd Floor Warehouse', image:FLOOR_IMG_2, zones:[
    { id:'f2z1', name:'Z1 (B2C)', x:30, y:48, color:'#e6c6d9' },
    { id:'f2z2', name:'Z2 (B2B)', x:40, y:38, color:'#8ecbe8' },
    { id:'f2z3', name:'Z3 (Inbound)', x:64, y:40, color:'#bfe6b0' }
  ]},
  { id:'f3', label:'ชั้น 3', sub:'3rd Floor Warehouse', image:FLOOR_IMG_3, zones:[
    { id:'f3z1', name:'Z1 (Pack)', x:41, y:40, color:'#f2a99a' },
    { id:'f3z2', name:'Z2 (CTO)', x:35, y:68, color:'#d7e8b0' },
    { id:'f3z3', name:'Z3 (CTO)', x:48, y:70, color:'#d7e8b0' },
    { id:'f3z4', name:'Z4 (Inbound)', x:61, y:55, color:'#8ecbe8' }
  ]},
  { id:'f4', label:'ชั้น 4', sub:'4th Floor Warehouse', image:FLOOR_IMG_4, zones:[
    { id:'f4z1', name:'B2B', x:63, y:40, color:'#8ecbe8' },
    { id:'f4z2', name:'IPCQ', x:68, y:60, color:'#d7e8b0' }
  ]}
];
let floorZoneOverrides={}, customZones={}, removedZoneIds=[], zoneAssignments={};
let activeFloorId='f1', activeZoneId=null, floorZoom=1, floorAddMode=false;
let zoneDrag=null;
const DEFAULT_AVATAR='data:image/svg+xml;charset=UTF-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320"><rect width="320" height="320" fill="#e8eef6"/><circle cx="160" cy="116" r="58" fill="#94a3b8"/><path d="M55 300c8-79 50-121 105-121s97 42 105 121" fill="#94a3b8"/><text x="160" y="310" text-anchor="middle" font-family="Arial" font-size="20" fill="#475569">EMPLOYEE</text></svg>`);
const CARD_W=220, CARD_H=150, GAP_X=48, GAP_Y=105;
const ORG_READ_ONLY=true;
let employees=[], positions={}, selectedId=null, zoom=.5, panX=35, panY=25, dragState=null, panState=null;
// recordMeta[id] = เวลาที่แก้ไขล่าสุดของพนักงานคนนั้น (ใช้เทียบตอน merge กับ Firebase แบบรายคน)
// deletedMeta[id] = เวลาที่ลบพนักงานคนนั้นล่าสุด (กันไม่ให้ merge เอากลับมา)
let recordMeta={}, deletedMeta={};
function touchEmployee(id,ts=Date.now()){ if(id==null)return; recordMeta[id]=ts; delete deletedMeta[id]; }
function touchDeleted(id,ts=Date.now()){ if(id==null)return; deletedMeta[id]=ts; delete recordMeta[id]; }
const TEAM_LEVELS=['M3','M2','M1','M0','O3','O2','O1','S'];
let teamPlans=[], activeTeamId=null, selectedTeamMemberId=null, teamSearchQuery='', teamLevelQuery='';
let teamDragState=null, teamPanState=null;
const $=id=>document.getElementById(id);
const board=$('board'), workspace=$('workspace'), cardsLayer=$('cards'), linksSvg=$('links');

function cloneOriginal(){ return ORIGINAL.map(e=>({...e})); }

// สายงานที่ต้องคงไว้ แม้กด "คืนค่าต้นฉบับ" ในแท็บ Org Chart
// M1 รหัส 05676 เป็นหัวหน้าโดยตรงของ O1 รหัส 05586 และ 05587
const RESET_KEEP_MANAGER_CODE='05676';
const RESET_KEEP_CHILD_CODES=['05586','05587'];
function cloneOriginalKeepingMainBranch(sourceEmployees=[]){
  const base=cloneOriginal();
  const managerSource=(sourceEmployees||[]).find(e=>String(e.employeeCode||'')===RESET_KEEP_MANAGER_CODE);
  if(!managerSource) return base;

  // ใช้ข้อมูล M1 ปัจจุบันทั้งหมด (ชื่อ รูป ตำแหน่ง และหัวหน้าของ M1) เพื่อไม่ให้หายตอน Reset
  let managerId=Number(managerSource.id);
  const idConflict=base.find(e=>e.id===managerId && String(e.employeeCode||'')!==RESET_KEEP_MANAGER_CODE);
  if(!Number.isFinite(managerId) || idConflict){
    managerId=Math.max(0,...base.map(e=>Number(e.id)||0))+1;
  }
  const manager={...managerSource,id:managerId};
  const managerIndex=base.findIndex(e=>String(e.employeeCode||'')===RESET_KEEP_MANAGER_CODE);
  if(managerIndex>=0) base[managerIndex]=manager;
  else base.push(manager);

  // บังคับให้ O1 สองคนนี้เป็นลูกทีมโดยตรงของ M1 รหัส 05676 เสมอหลัง Reset
  RESET_KEEP_CHILD_CODES.forEach(code=>{
    const child=base.find(e=>String(e.employeeCode||'')===code);
    if(child) child.supervisorId=managerId;
  });
  return base;
}
function storageGet(){try{return localStorage.getItem(STORAGE_KEY)}catch(e){return null}}
function storageSet(v){try{localStorage.setItem(STORAGE_KEY,v)}catch(e){}}
function storageRemove(){try{localStorage.removeItem(STORAGE_KEY)}catch(e){}}
function byId(id){ return employees.find(e=>e.id===Number(id)); }
// สำหรับ Org Chart หลัก ระดับเดียวกันต้องเป็นเพื่อนร่วมระดับ ไม่ใช่หัวหน้า-ลูกน้องในแนวตั้ง
// หาก supervisorId เดิมชี้ไปยังคนระดับเดียวกัน ระบบจะไล่ขึ้นไปหาหัวหน้าคนแรกที่ระดับสูงกว่าจริง
function effectiveSupervisorId(employeeOrId){
  const employee=typeof employeeOrId==='object'?employeeOrId:byId(employeeOrId);
  if(!employee)return null;
  const seen=new Set([Number(employee.id)]);let supervisor=byId(employee.supervisorId);
  while(supervisor&&!seen.has(Number(supervisor.id))){
    if(levelRank(supervisor.level)<levelRank(employee.level))return Number(supervisor.id);
    seen.add(Number(supervisor.id));supervisor=byId(supervisor.supervisorId);
  }
  return null;
}
function childrenOf(id){ return employees.filter(e=>effectiveSupervisorId(e)===Number(id)); }
function showToast(msg){ const t=$('toast'); t.textContent=msg; t.classList.add('show'); clearTimeout(t._tm); t._tm=setTimeout(()=>t.classList.remove('show'),1800); }
function escapeHtml(s){return String(s??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));}

function normalizeEmployee(s){
  const id=Number(s.id), o=ORIGINAL.find(x=>x.id===id);
  if(o){
    // Saved edits (supervisorId from drag&drop, name/position edits, etc.) must win over
    // the original imported Excel row - the Excel row is only used to FILL IN fields the
    // saved record doesn't have (e.g. brand new fields added to a later Excel import).
    const supSource=Object.prototype.hasOwnProperty.call(s,'supervisorId')?s:o;
    return {...o,...s,id,
      supervisorId:supSource.supervisorId==null||supSource.supervisorId===''?null:Number(supSource.supervisorId),
      note:s.note??o.note??'',
      deptCost:Object.prototype.hasOwnProperty.call(s,'deptCost')?(s.deptCost||''):(o.deptCost||''),
      image:o.image||s.image||DEFAULT_AVATAR};
  }
  return {...s,id,supervisorId:s.supervisorId==null||s.supervisorId===''?null:Number(s.supervisorId),deptCost:s.deptCost||'',image:s.image||DEFAULT_AVATAR};
}
function mergeEmployeesWithCurrentMaster(savedEmployees){
  const list=Array.isArray(savedEmployees)?savedEmployees:[];
  const savedById=new Map(list.map(e=>[Number(e.id),e]));
  const master=ORIGINAL.map(o=>{const saved=savedById.get(Number(o.id));return normalizeEmployee({...o,...saved,note:saved?.note??o.note??'',deptCost:(saved&&Object.prototype.hasOwnProperty.call(saved,'deptCost'))?saved.deptCost:(o.deptCost||'')});});
  const masterIds=new Set(ORIGINAL.map(o=>Number(o.id)));
  const custom=list.filter(e=>!masterIds.has(Number(e.id))&&!e.sourceRow).map(normalizeEmployee);
  return resolveSupervisorNames([...master,...custom]);
}
// พนักงานต้นฉบับบางคนมีหัวหน้าที่ถูกเพิ่มทีหลังผ่านหน้าเว็บ (ไม่มี id ตายตัว)
// จึงระบุหัวหน้าด้วยชื่อ (supervisorName) แล้วจับคู่ตอนโหลด หากยังไม่ได้กำหนดหัวหน้า
function resolveSupervisorNames(list){
  const norm=v=>String(v||'').replace(/\s+/g,' ').trim();
  list.forEach(e=>{
    if(e.supervisorId!=null||!e.supervisorName)return;
    const sup=list.find(x=>x.id!==e.id&&norm(x.name)===norm(e.supervisorName));
    if(sup)e.supervisorId=Number(sup.id);
  });
  return list;
}
function sanitizePositions(raw){
  const valid=new Set(employees.map(e=>Number(e.id))),out={};
  Object.entries(raw||{}).forEach(([id,p])=>{if(valid.has(Number(id))&&p)out[id]={x:Number(p.x)||0,y:Number(p.y)||0}});
  return out;
}
function loadState(){
  employees=cloneOriginal(); positions={}; recordMeta={}; deletedMeta={};
  try{
    const saved=JSON.parse(storageGet()||'null');
    if(saved && Array.isArray(saved.employees)){
      employees=mergeEmployeesWithCurrentMaster(saved.employees);
      positions=sanitizePositions(saved.positions);
      recordMeta={...(saved.recordMeta||{})}; deletedMeta={...(saved.deletedMeta||{})};
      zoom=saved.view?.zoom||.5; panX=saved.view?.panX??35; panY=saved.view?.panY??25;
      layoutMode=saved.layoutMode==='rows'?'rows':'tree';
      if(employees.length && employees.some(e=>!positions[e.id])) autoLayout(false);
      loadFloorMapState(saved.floorMap);
      loadTeamPlanState(saved.teamPlans);
    } else { loadTeamPlanState(null); autoLayout(false); }
  }catch(e){ employees=cloneOriginal();positions={};loadTeamPlanState(null);autoLayout(false); }
}
function stateForSave(){
  return {version:7,masterDataVersion:MASTER_DATA_VERSION,savedAt:new Date().toISOString(),employees:employees.map(e=>{
    const copy={...e};
    if(ORIGINAL.some(o=>o.id===e.id)) delete copy.image;
    return copy;
  }),positions,recordMeta,deletedMeta,view:{zoom,panX,panY},layoutMode,
  floorMap:{floorZoneOverrides,customZones,removedZoneIds,zoneAssignments},teamPlans};
}
// Org Chart viewport (zoom/pan) และโหมดจัดวาง (ต้นไม้/แถว) เป็นค่าประจำเครื่อง/เบราว์เซอร์เท่านั้น
// ไม่ส่งขึ้น Firebase เพื่อให้ผู้ใช้หลายคนเลือกมุมมองของตัวเองได้อิสระ ไม่ถูกคนอื่น sync มาทับ
function stateForCloudSave(){
  const state=stateForSave();
  delete state.view;
  delete state.layoutMode;
  return state;
}
let localViewSaveTimer=null;
function saveLocalStateOnly(){ storageSet(JSON.stringify(stateForSave())); }
function scheduleLocalViewSave(){
  clearTimeout(localViewSaveTimer);
  localViewSaveTimer=setTimeout(saveLocalStateOnly,120);
}
function saveState(notify=true){
  storageSet(JSON.stringify(stateForSave()));
  if(!applyingRemoteState && cloudConnected) scheduleCloudSave();
  if(notify)showToast('บันทึกแผนในเครื่องแล้ว');
}
function scheduleCloudSave(){
  clearTimeout(cloudSaveTimer);
  cloudSaveTimer=setTimeout(()=>cloudSave(false),900);
}

function readCloudConfig(){
  return {projectId:FIREBASE_CONFIG.projectId,collection:CLOUD_COLLECTION,chartKey:'main'};
}
function writeCloudConfig(config){
  cloudConnected=true;
  try{localStorage.setItem(CLOUD_CONFIG_KEY,JSON.stringify({enabled:true,chartKey:config?.chartKey||'main'}))}catch(e){}
}
function removeCloudConfig(){
  cloudConnected=false;
  try{localStorage.setItem(CLOUD_CONFIG_KEY,JSON.stringify({enabled:false,chartKey:'main'}))}catch(e){}
  unsubscribeRealtime();
  updateCloudStatus('Firebase หยุดเชื่อมต่อชั่วคราว','error');
}
function unsubscribeRealtime(){
  if(typeof unsubscribeCloud==='function'){try{unsubscribeCloud();}catch(e){}}
  unsubscribeCloud=null;
}
function getCloudDocRef(){
  const config=readCloudConfig();
  return doc(cloudDb,config.collection,config.chartKey||'main');
}
function subscribeRealtime(){
  if(!cloudConnected)return;
  unsubscribeRealtime();
  const chartKey=readCloudConfig().chartKey||'main';
  try{
    unsubscribeCloud=onSnapshot(getCloudDocRef(),snap=>{
      if(!snap.exists()){
        updateCloudStatus(`Firebase: ${chartKey} (พร้อมบันทึกครั้งแรก)`,'busy');
        return;
      }
      const row=snap.data()||{};
      if(!row.state)return;
      if(row.updatedBy===CLIENT_ID){
        updateCloudStatus(`Firebase: ${chartKey} (Realtime)`,'ok');
        return;
      }
      const updatedAt=Number(row.updatedAt||0);
      if(updatedAt && updatedAt===lastAppliedUpdatedAt)return;
      lastAppliedUpdatedAt=updatedAt;
      applyingRemoteState=true;
      let changedNow=false;
      try{changedNow=applySharedState(row.state);}finally{applyingRemoteState=false;}
      updateCloudStatus(`Firebase: ${chartKey} (Realtime)`,'ok');
      if(changedNow)showToast('รับการอัปเดตใหม่จาก Firebase แล้ว');
    },error=>{
      console.error(error);
      updateCloudStatus('เชื่อม Firebase ไม่สำเร็จ','error');
      showToast(`Firebase Error: ${error.message||error}`);
    });
    updateCloudStatus(`Firebase: ${chartKey} (กำลังเชื่อม…)`,'busy');
  }catch(e){
    console.error('เชื่อม Realtime ไม่สำเร็จ',e);
    updateCloudStatus('เชื่อม Firebase ไม่สำเร็จ','error');
  }
}
function updateCloudStatus(message,type=''){
  const el=$('cloudStatus');if(!el)return;
  el.className='cloud-status'+(type?' '+type:'');
  el.textContent=message||(cloudConnected?'Firebase: main':'Firebase หยุดเชื่อมต่อ');
}
function openCloudModal(){
  $('cloudUrl').value=FIREBASE_CONFIG.projectId;
  $('cloudKey').value=CLOUD_COLLECTION;
  $('cloudChartKey').value='main';
  $('cloudModal').hidden=false;
}
function closeCloudModal(){$('cloudModal').hidden=true;}
function saveCloudConfig(){
  writeCloudConfig({chartKey:'main'});
  closeCloudModal();
  updateCloudStatus('Firebase: main (กำลังเชื่อม…)','busy');
  subscribeRealtime();
  cloudLoad(false);
  showToast('เชื่อม Firebase แล้ว');
}
// merge ข้อมูลพนักงาน+ตำแหน่ง "รายคน" ระหว่างของเครื่องนี้ (local) กับของ Firebase (remote)
// แทนที่จะทับกันทั้งก้อน ใครแก้คนไหนล่าสุด (recordMeta[id]) คนนั้นชนะเฉพาะ "คนนั้น" เท่านั้น
// คืนค่า {employees, positions, meta, deleted, changed} - changed=true หมายถึงผลลัพธ์ต่างจาก remote เดิม ต้อง sync กลับ
// ---- ตัวช่วยกันการเซฟวนไปมา (sync loop) ----
// เทียบข้อมูลแบบเรียงคีย์ และตัดฟิลด์ที่ไม่ได้เก็บใน Firebase ออก (รูปของพนักงานต้นฉบับ)
// เดิมเทียบด้วย JSON.stringify ตรง ๆ ทำให้ "ต่างกัน" ทุกครั้ง -> เซฟกลับ -> อีกเครื่องรับ -> เซฟกลับ วนไม่จบ
function stableStringify(v){
  if(Array.isArray(v))return '['+v.map(stableStringify).join(',')+']';
  if(v&&typeof v==='object')return '{'+Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>JSON.stringify(k)+':'+stableStringify(v[k])).join(',')+'}';
  return JSON.stringify(v===undefined?null:v);
}
const ORIGINAL_IDS=new Set(ORIGINAL.map(o=>Number(o.id)));
function comparableEmployee(e){
  if(!e)return null;
  const c={...e};
  if(ORIGINAL_IDS.has(Number(c.id)))delete c.image;
  return stableStringify(c);
}
// ลายเซ็นของข้อมูลที่ใช้ร่วมกัน ใช้ตัดสินว่าต้องวาดหน้าจอใหม่หรือไม่
// แยกลายเซ็นตามหน้า: แก้ทีม/โซนคลัง จะไม่ทำให้หน้า Org Chart ต้องวาดใหม่
function orgSignature(){
  // Org Chart หลักเป็นโหมดดูอย่างเดียว ตำแหน่งการ์ดคำนวณใหม่ทุกครั้งตามโหมดของแต่ละเครื่อง จึงไม่นับ
  return stableStringify({employees:employees.map(e=>comparableEmployee(e)),positions:ORG_READ_ONLY?null:positions});
}
function floorSignature(){return stableStringify({floorZoneOverrides,customZones,removedZoneIds,zoneAssignments});}
// ไม่นับ view (ซูม/เลื่อน) ของทีม เพราะเป็นมุมมองของแต่ละคน
function teamSignature(){return stableStringify(teamPlans.map(p=>({...p,view:null})));}
// ล็อกจอไว้ที่การ์ดที่กำลังดู (การ์ดที่เลือก หรือการ์ดที่อยู่กลางจอ) ระหว่างจัดเรียงใหม่
function captureOrgAnchor(){
  const r=workspace.getBoundingClientRect();if(!r.width)return null;
  let id=selectedId&&positions[selectedId]?selectedId:null;
  if(!id){
    const cx=(r.width/2-panX)/zoom,cy=(r.height/2-panY)/zoom;let best=Infinity;
    Object.entries(positions).forEach(([k,p])=>{const d=Math.hypot(p.x+CARD_W/2-cx,p.y+CARD_H/2-cy);if(d<best){best=d;id=Number(k);}});
  }
  const p=positions[id];if(!p)return null;
  return {id,sx:p.x*zoom+panX,sy:p.y*zoom+panY};
}
function restoreOrgAnchor(a){
  const p=a&&positions[a.id];if(!p)return;
  panX=a.sx-p.x*zoom;panY=a.sy-p.y*zoom;applyTransform();
}
let lastEchoSaveAt=0, masterRefreshPushed=false;
function mergeEmployeeState(remote){
  const localMap={}; employees.forEach(e=>localMap[e.id]=e);
  const remoteMap={}; (remote?.employees||[]).forEach(e=>remoteMap[e.id]=e);
  const localMeta=recordMeta, remoteMeta=remote?.recordMeta||{};
  const localDel=deletedMeta, remoteDel=remote?.deletedMeta||{};
  const remotePositions=remote?.positions||{};
  const ids=new Set([
    ...Object.keys(localMap),...Object.keys(remoteMap),
    ...Object.keys(localDel),...Object.keys(remoteDel)
  ].map(Number));
  const outMap={},outPositions={},outMeta={},outDeleted={};
  let changed=false;
  ids.forEach(id=>{
    const lt=Number(localMeta[id]||0), rt=Number(remoteMeta[id]||0);
    const ldt=Number(localDel[id]||0), rdt=Number(remoteDel[id]||0);
    const latest=Math.max(lt,rt,ldt,rdt);
    let winner; // 'local' | 'remote' | 'local-del' | 'remote-del'
    if(latest===0){ winner=localMap[id]!==undefined?'local':'remote'; }
    else if(ldt===latest) winner='local-del';
    else if(rdt===latest) winner='remote-del';
    else if(lt===latest) winner='local';
    else winner='remote';
    if(winner==='local-del'||winner==='remote-del'){
      outDeleted[id]=winner==='local-del'?ldt:rdt;
      if(winner==='remote-del'&&localMap[id]!==undefined)changed=true;
      return;
    }
    if(winner==='local'){
      if(localMap[id]===undefined)return;
      outMap[id]=localMap[id]; outMeta[id]=lt; if(positions[id])outPositions[id]=positions[id];
      if(comparableEmployee(remoteMap[id])!==comparableEmployee(localMap[id])||(!ORG_READ_ONLY&&stableStringify(remotePositions[id])!==stableStringify(positions[id])))changed=true;
    }else{
      if(remoteMap[id]===undefined)return;
      outMap[id]=remoteMap[id]; outMeta[id]=rt; if(remotePositions[id])outPositions[id]=remotePositions[id];
      if(localMap[id]===undefined||comparableEmployee(remoteMap[id])!==comparableEmployee(localMap[id]))changed=true;
    }
  });
  return {employees:Object.values(outMap),positions:outPositions,meta:outMeta,deleted:outDeleted,changed};
}
function applySharedState(s){
  if(!s||!Array.isArray(s.employees))throw new Error('ข้อมูลส่วนกลางไม่ถูกต้อง');
  const needsMasterRefresh=s.masterDataVersion!==MASTER_DATA_VERSION&&!masterRefreshPushed;
  const orgBefore=orgSignature(), floorBefore=floorSignature(), teamBefore=teamSignature(), keepSelectedId=selectedId;
  const anchor=captureOrgAnchor();
  // merge รายคน: ใครแก้คนไหนล่าสุด (recordMeta) คนนั้นชนะเฉพาะคนนั้น แทนที่จะทับข้อมูลทุกคนทั้งก้อน
  const merged=mergeEmployeeState(s);
  employees=mergeEmployeesWithCurrentMaster(merged.employees);
  positions=sanitizePositions(merged.positions);
  recordMeta=merged.meta; deletedMeta=merged.deleted;
  // มุมมอง Org Chart (zoom/pan) และโหมดจัดวาง (ต้นไม้/แถว) ต้องเป็นค่า Local View ของแต่ละเครื่องเท่านั้น
  // ห้ามนำจาก Firebase มาใช้ เพราะจะทำให้ผู้ใช้คนอื่นเปลี่ยนมุมมอง/โหมดแล้วหน้าจอของเราสลับตาม
  if($('layoutModeSelect'))$('layoutModeSelect').value=layoutMode;
  const keepZoneId=activeZoneId;
  loadFloorMapState(s.floorMap);
  if(keepZoneId&&findZone(keepZoneId))activeZoneId=keepZoneId;
  loadTeamPlanState(s.teamPlans);
  const orgChanged=orgSignature()!==orgBefore, floorChanged=floorSignature()!==floorBefore, teamChanged=teamSignature()!==teamBefore;
  selectedId=byId(keepSelectedId)?keepSelectedId:null;
  if(orgChanged||floorChanged||teamChanged){
    const oldApplying=applyingRemoteState; applyingRemoteState=true;
    try{saveState(false);}finally{applyingRemoteState=oldApplying;}
  }
  // วาดใหม่เฉพาะส่วนที่ข้อมูลเปลี่ยนจริง และล็อกจอไว้ที่การ์ดเดิม
  if(orgChanged){autoLayout(false);renderAll();restoreOrgAnchor(anchor);}
  if(floorChanged&&mainView==='floor')renderFloorView();
  if(teamChanged&&mainView==='team')renderTeamView();
  // sync กลับเฉพาะเมื่อเครื่องนี้มีข้อมูลใหม่กว่าจริง และไม่เกิน 1 ครั้งต่อ 15 วินาที (กันวนกับเครื่องที่ยังเปิดเวอร์ชันเก่า)
  const now=Date.now();
  if((merged.changed||needsMasterRefresh)&&cloudConnected&&now-lastEchoSaveAt>15000){
    lastEchoSaveAt=now; if(needsMasterRefresh)masterRefreshPushed=true;
    setTimeout(()=>cloudSave(false),700);
  }
  // แจ้งเตือนเฉพาะเมื่อหน้าที่กำลังดูอยู่มีข้อมูลเปลี่ยน
  return (mainView==='org'&&orgChanged)||(mainView==='floor'&&floorChanged)||(mainView==='team'&&teamChanged);
}
async function cloudLoad(notify=true){
  if(!cloudConnected){openCloudModal();return false;}
  try{
    updateCloudStatus('กำลังโหลดจาก Firebase…','busy');
    const snap=await getDoc(getCloudDocRef());
    if(!snap.exists()){
      updateCloudStatus('ยังไม่มีข้อมูลส่วนกลาง','busy');
      if(notify)showToast('ยังไม่มีข้อมูลส่วนกลาง ให้กด “บันทึกส่วนกลาง” ครั้งแรก');
      subscribeRealtime();
      return false;
    }
    const data=snap.data()||{};
    lastAppliedUpdatedAt=Number(data.updatedAt||0);
    applyingRemoteState=true;
    try{applySharedState(data.state);}finally{applyingRemoteState=false;}
    updateCloudStatus('Firebase: main (Realtime)','ok');
    if(notify)showToast('โหลด Org Chart จาก Firebase แล้ว');
    subscribeRealtime();
    return true;
  }catch(e){
    console.error(e);updateCloudStatus('เชื่อม Firebase ไม่สำเร็จ','error');
    if(notify)showToast(`Firebase Error: ${e.message||e}`);
    return false;
  }
}
async function cloudSave(notify=true){
  if(!cloudConnected){openCloudModal();return false;}
  try{
    updateCloudStatus('กำลังบันทึก Firebase…','busy');
    // ดึงข้อมูลล่าสุดจาก Firebase มาก่อน แล้ว merge แบบรายคนกับของเครื่องนี้
    // กันไม่ให้การเซฟของเราทับข้อมูลของเพื่อนร่วมทีมที่เพิ่งแก้ไปแต่ยังไม่ทันมาถึงเครื่องเรา
    let remoteState=null;
    try{ const snap=await getDoc(getCloudDocRef()); if(snap.exists())remoteState=(snap.data()||{}).state||null; }catch(e){}
    if(remoteState){
      const sigBefore=orgSignature(), keepSelectedId=selectedId, anchor=captureOrgAnchor();
      const merged=mergeEmployeeState(remoteState);
      employees=mergeEmployeesWithCurrentMaster(merged.employees);
      positions=sanitizePositions(merged.positions);
      recordMeta=merged.meta; deletedMeta=merged.deleted;
      if(orgSignature()!==sigBefore){
        if(ORG_READ_ONLY)autoLayout(false);
        selectedId=byId(keepSelectedId)?keepSelectedId:null;
        renderAll();restoreOrgAnchor(anchor);
      }
    }
    const updatedAt=Date.now();
    await setDoc(getCloudDocRef(),{
      state:stateForCloudSave(),
      updatedAt,
      updatedBy:CLIENT_ID
    },{merge:true});
    lastAppliedUpdatedAt=updatedAt;
    storageSet(JSON.stringify(stateForSave()));
    updateCloudStatus('Firebase: main (Realtime)','ok');
    if(notify)showToast('บันทึก Org Chart ลง Firebase แล้ว (รวมกับข้อมูลล่าสุดของทีมแล้ว)');
    return true;
  }catch(e){
    console.error(e);updateCloudStatus('บันทึก Firebase ไม่สำเร็จ','error');
    if(notify)showToast(`Firebase Error: ${e.message||e}`);
    return false;
  }
}

function buildTree(){
  const map=new Map(employees.map(e=>[e.id,[]]));
  const roots=[];
  employees.forEach(e=>{const supervisorId=effectiveSupervisorId(e);if(supervisorId&&map.has(supervisorId))map.get(supervisorId).push(e.id);else roots.push(e.id);});
  map.forEach(arr=>arr.sort((a,b)=>{const A=byId(a),B=byId(b);return levelRank(A.level)-levelRank(B.level)||A.displayName.localeCompare(B.displayName,'th');}));
  return {map,roots};
}
function levelRank(l){return ({M3:1,M2:2,M1:3,M0:4,O3:5,O2:6,O1:7,S:8})[l]||9;}
function canMapUnder(employeeOrId,supervisorOrId,employeeLevelOverride=null){
  const emp=typeof employeeOrId==='object'?employeeOrId:byId(employeeOrId);
  const sup=typeof supervisorOrId==='object'?supervisorOrId:byId(supervisorOrId);
  if(!emp||!sup||emp.id===sup.id)return false;
  const employeeLevel=employeeLevelOverride||emp.level;
  // ตัวเลข rank น้อยกว่า = ระดับสูงกว่า เช่น M1(3) สูงกว่า O1(7)
  return levelRank(sup.level)<levelRank(employeeLevel);
}
function hierarchyRuleMessage(emp,sup){
  return `Mapping ไม่ได้: ${emp?.level||'-'} ต้องอยู่ใต้หัวหน้าที่มีระดับสูงกว่า (เป้าหมาย ${sup?.level||'-'})`;
}

let layoutMode='tree';
function autoLayout(notify=true){
  if(layoutMode==='tree') autoLayoutTree(notify); else autoLayoutRows(notify);
}
function autoLayoutRows(notify=true){
  const LEVEL_ORDER=['M3','M2','M1','M0','O3','O2','O1','S'];
  const {map,roots}=buildTree();
  // DFS order (rooted at top managers) so people under the same supervisor still cluster
  // horizontally next to each other, even though vertical placement is now by level row.
  const order=[]; const seen=new Set();
  function dfs(id){
    if(seen.has(id))return; seen.add(id); order.push(id);
    (map.get(id)||[]).forEach(dfs);
  }
  roots.forEach(dfs);
  employees.forEach(e=>{ if(!seen.has(e.id)){ seen.add(e.id); order.push(e.id); } });

  const rows={}; LEVEL_ORDER.forEach(l=>rows[l]=[]); rows._other=[];
  order.forEach(id=>{
    const e=byId(id); if(!e) return;
    const key=LEVEL_ORDER.includes(e.level)?e.level:'_other';
    rows[key].push(id);
  });

  const levelColors={M3:'#7f1d1d',M2:'#b45309',M1:'#a16207',M0:'#ca8a04',O3:'#1d4ed8',O2:'#0f766e',O1:'#475569',S:'#6b21a8',_other:'#334155'};
  const softColors={M3:'#f6cdd0',M2:'#fbdcb8',M1:'#faedad',M0:'#fef3c7',O3:'#c3ddf9',O2:'#b9ecdf',O1:'#d7dee6',S:'#e3cdf3',_other:'#dde2e8'};
  positions={};
  let y=120,stepIndex=0; const rowInfo=[];
  [...LEVEL_ORDER,'_other'].forEach(key=>{
    const ids=rows[key];
    if(!ids.length) return;
    // เยื้องแต่ละระดับให้เกิดทรงขั้นบันไดที่อ่านลำดับจากบนลงล่างได้ทันที
    const startX=140+stepIndex*105;let x=startX;
    ids.forEach(id=>{ positions[id]={x,y}; x+=CARD_W+GAP_X; });
    rowInfo.push({label:key==='_other'?'อื่นๆ':key,y:y+CARD_H/2,top:y,count:ids.length,color:levelColors[key],soft:softColors[key],rowMaxX:x,startX});
    y+=CARD_H+GAP_Y;stepIndex++;
  });

  const maxX=Math.max(...Object.values(positions).map(p=>p.x+CARD_W),2000);
  const maxY=Math.max(...Object.values(positions).map(p=>p.y+CARD_H),1200);
  board.style.width=(maxX+300)+'px'; board.style.height=(maxY+300)+'px';
  renderLevelLabels(rowInfo,maxX);
  renderPositions(); drawLinks(); if(notify){zoom=.6;const top=employees.find(e=>!e.supervisorId)||employees[0];if(top)focusRootTop(top.id);saveState(false);if(cloudConnected)cloudSave(false);showToast('จัดเรียงเป็นขั้นบันไดตามระดับแล้ว');}
}
function autoLayoutTree(notify=true){
  const {map,roots}=buildTree();
  const seen=new Set(),presentRanks=[...new Set(employees.map(e=>levelRank(e.level)))].sort((a,b)=>a-b);
  const yByRank=new Map(presentRanks.map((rank,index)=>[rank,120+index*(CARD_H+GAP_Y)]));
  let cursorX=140;positions={};
  // จัด X ตามกลุ่มสายงาน แต่บังคับ Y จากระดับเท่านั้น จึงไม่มี M2 คนใดอยู่เหนือ M2 อีกคน
  function placeSubtree(id){
    if(seen.has(id))return positions[id]?.x??null;
    seen.add(id);
    const employee=byId(id),kids=(map.get(id)||[]).filter(childId=>childId!==id);
    const childXs=kids.map(placeSubtree).filter(Number.isFinite);
    let x;
    if(childXs.length){x=(Math.min(...childXs)+Math.max(...childXs))/2;}
    else{x=cursorX;cursorX+=CARD_W+GAP_X;}
    positions[id]={x,y:yByRank.get(levelRank(employee?.level))??120};
    return x;
  }
  roots.slice().sort((a,b)=>levelRank(byId(a)?.level)-levelRank(byId(b)?.level)||displayName(byId(a)).localeCompare(displayName(byId(b)),'th')).forEach(id=>{placeSubtree(id);cursorX+=120;});
  employees.forEach(e=>{if(!seen.has(e.id)){placeSubtree(e.id);cursorX+=120;}});
  const maxX=Math.max(...Object.values(positions).map(p=>p.x+CARD_W),2000);
  const maxY=Math.max(...Object.values(positions).map(p=>p.y+CARD_H),1200);
  board.style.width=(maxX+300)+'px'; board.style.height=(maxY+300)+'px';
  renderLevelLabels([],0);
  renderPositions(); drawLinks(); if(notify){zoom=.6;const top=employees.find(e=>!e.supervisorId)||employees[0];if(top)focusRootTop(top.id);saveState(false);if(cloudConnected)cloudSave(false);showToast('จัดเรียงตามโครงสร้างหัวหน้าแล้ว');}
}
function renderLevelLabels(rows,maxX){
  const el=$('levelLabels'); if(!el) return;
  const pad=16;
  el.innerHTML=rows.map(r=>{const left=Math.max(0,(r.startX||130)-130);return `<div class="level-row-band" style="left:${left}px;top:${r.top-pad}px;width:${Math.max(500,maxX-left+60)}px;height:${CARD_H+pad*2}px;background:${r.soft}"></div><div class="level-row-label" style="left:${left}px;top:${r.y}px"><b style="background:${r.color}">${escapeHtml(r.label)}</b><i>${r.count} คน</i></div>`}).join('');
}

function renderAll(){
  cardsLayer.innerHTML='';
  employees.forEach(e=>{
    const c=document.createElement('article'); c.className='card'; c.dataset.id=e.id;
    const isHead=effectiveSupervisorId(e)==null;
    c.innerHTML=`<div class="card-level level-${escapeHtml(e.level)}"></div><div class="drag-hint">⠿</div><div class="card-body"><img src="${e.image||DEFAULT_AVATAR}" alt="" loading="lazy" decoding="async"><div class="card-main"><div class="card-name">${escapeHtml(displayName(e))}</div><div class="card-position">${escapeHtml(e.position||'-')}</div><div class="card-meta"><span class="badge">${escapeHtml(e.level||'-')}</span><span class="badge">${escapeHtml(e.employeeCode||'-')}</span>${e.deptCost?`<span class="badge dept-cost">${escapeHtml(e.deptCost)}</span>`:''}${isHead?'<span class="badge head-badge">หัวหน้า</span>':''}</div></div></div><div class="card-foot"><span>${escapeHtml(e.section||e.department||'-')}</span><span>${childrenOf(e.id).length} ลูกทีม</span></div>`;
    c.title='คลิกเพื่อดูรายละเอียดพนักงาน';
    if(!ORG_READ_ONLY)c.addEventListener('pointerdown',startCardDrag);
    c.addEventListener('click',ev=>{ev.stopPropagation();if(dragState&&dragState.moved)return;selectEmployee(e.id);});
    cardsLayer.appendChild(c);
  });
  renderPositions(); populateFilters(); renderEmployeeList(); drawLinks(); updateInspector(); updateCounts(); applyTransform();
}
function displayName(e){return (e.name||'')+(e.nickname?` (${e.nickname})`:'');}
function renderPositions(){document.querySelectorAll('.card').forEach(c=>{const p=positions[c.dataset.id]||{x:100,y:100};c.style.left=p.x+'px';c.style.top=p.y+'px';c.classList.toggle('selected',Number(c.dataset.id)===selectedId);});}

function clearDropTarget(){
  document.querySelectorAll('.card.drop-target,.card.invalid-target').forEach(c=>c.classList.remove('drop-target','invalid-target'));
}
function getDropTargetAt(clientX,clientY){
  if(!dragState)return null;
  const el=document.elementFromPoint(clientX,clientY);
  const card=el&&el.closest?el.closest('.card'):null;
  if(!card)return null;
  const id=Number(card.dataset.id);
  if(!id||dragState.branchIds.has(id))return null;
  return id;
}
function startCardDrag(ev){
  if(ORG_READ_ONLY){showToast('Org Chart หลักเป็นโหมดดูอย่างเดียว — ทดลองย้ายสายได้ในหน้า “สร้างทีม”');return;}
  if(ev.button!==0)return;
  ev.preventDefault();ev.stopPropagation();
  const id=Number(ev.currentTarget.dataset.id);selectEmployee(id);
  const branchIds=ev.shiftKey?new Set([id]):new Set([id,...descendantsOf(id)]);
  const originals={};branchIds.forEach(x=>{const p=positions[x]||{x:0,y:0};originals[x]={x:p.x,y:p.y};});
  dragState={id,pointerId:ev.pointerId,startX:ev.clientX,startY:ev.clientY,el:ev.currentTarget,moved:false,branchIds,originals,dropTargetId:null,dropTargetValid:false};
  ev.currentTarget.classList.add('dragging');
  document.querySelectorAll('.card').forEach(c=>{if(branchIds.has(Number(c.dataset.id)))c.classList.add('drag-branch');});
  try{ev.currentTarget.setPointerCapture(ev.pointerId);}catch(e){}
  window.addEventListener('pointermove',moveCard,{passive:false});
  window.addEventListener('pointerup',endCardDrag,{once:true});
  window.addEventListener('pointercancel',cancelCardDrag,{once:true});
}
function moveCard(ev){
  if(!dragState||ev.pointerId!==dragState.pointerId)return;
  ev.preventDefault();
  const dx=(ev.clientX-dragState.startX)/zoom,dy=(ev.clientY-dragState.startY)/zoom;
  if(Math.abs(dx)+Math.abs(dy)>4)dragState.moved=true;
  if(!dragState.moved)return;
  dragState.branchIds.forEach(id=>{
    const o=dragState.originals[id];
    positions[id]={x:Math.max(0,o.x+dx),y:Math.max(0,o.y+dy)};
    const el=document.querySelector(`.card[data-id="${id}"]`);
    if(el){el.style.left=positions[id].x+'px';el.style.top=positions[id].y+'px';}
  });
  clearDropTarget();
  const targetId=getDropTargetAt(ev.clientX,ev.clientY);
  dragState.dropTargetId=targetId;
  dragState.dropTargetValid=!!(targetId&&canMapUnder(dragState.id,targetId));
  if(targetId){
    const t=document.querySelector(`.card[data-id="${targetId}"]`);
    if(t)t.classList.add(dragState.dropTargetValid?'drop-target':'invalid-target');
  }
  drawLinks();
}
function cleanupCardDrag(){
  clearDropTarget();
  document.querySelectorAll('.card.dragging,.card.drag-branch').forEach(c=>c.classList.remove('dragging','drag-branch'));
  window.removeEventListener('pointermove',moveCard);
}
function endCardDrag(ev){
  if(!dragState||ev.pointerId!==dragState.pointerId)return;
  const state=dragState;dragState=null;cleanupCardDrag();
  if(!state.moved)return;
  const e=byId(state.id);
  const ts=Date.now();
  if(state.dropTargetId&&e){
    const sup=byId(state.dropTargetId);
    if(!state.dropTargetValid||!canMapUnder(e,sup)){
      Object.entries(state.originals).forEach(([id,p])=>{positions[id]={x:p.x,y:p.y};});
      renderPositions();drawLinks();
      showToast(hierarchyRuleMessage(e,sup));
      return;
    }
    e.supervisorId=state.dropTargetId;
    state.branchIds.forEach(id=>touchEmployee(id,ts));
    saveState(false);renderAll();selectEmployee(e.id);
    showToast(`Mapping ${e.level} → ${sup.level} สำเร็จ: ${displayName(e)} อยู่ใต้ ${displayName(sup)}`);
  }else{
    state.branchIds.forEach(id=>touchEmployee(id,ts));
    saveState(false);drawLinks();showToast(state.branchIds.size>1?`ย้ายทั้งสาย ${state.branchIds.size} คนแล้ว`:'ย้ายตำแหน่งแล้ว');
  }
}
function cancelCardDrag(ev){
  if(!dragState)return;
  const state=dragState;dragState=null;
  Object.entries(state.originals).forEach(([id,p])=>{positions[id]={x:p.x,y:p.y};});
  cleanupCardDrag();renderPositions();drawLinks();
}

function drawLinks(){
  const paths=[];
  employees.forEach(e=>{
    const supervisorId=effectiveSupervisorId(e);
    if(!supervisorId||!positions[supervisorId]||!positions[e.id])return;
    const a=positions[supervisorId],b=positions[e.id];
    const x1=a.x+CARD_W/2,y1=a.y+CARD_H,x2=b.x+CARD_W/2,y2=b.y,mid=y1+(y2-y1)*.5;
    const selected=(selectedId===e.id||selectedId===supervisorId)?'selected':'';
    paths.push(`<path class="${selected}" d="M ${x1} ${y1} V ${mid} H ${x2} V ${y2}"/>`);
  }); linksSvg.innerHTML=paths.join('');
}

function selectEmployee(id){selectedId=Number(id);document.querySelectorAll('.card').forEach(c=>c.classList.toggle('selected',Number(c.dataset.id)===selectedId));document.querySelectorAll('.emp-list-item').forEach(c=>c.classList.toggle('active',Number(c.dataset.id)===selectedId));updateInspector();drawLinks();}
function updateInspector(){
  const e=byId(selectedId); $('inspectorEmpty').hidden=!!e; $('inspectorForm').hidden=!e; if(!e)return;
  $('selImage').src=e.image||DEFAULT_AVATAR;$('selDisplay').textContent=displayName(e);$('selCode').textContent=`รหัส ${e.employeeCode} • ${e.level}${e.deptCost?' • Dept-Cost '+e.deptCost:''}`;
  $('editName').value=e.name||'';$('editNickname').value=e.nickname||'';$('editPosition').value=e.position||'';$('editDepartment').value=e.department||'';$('editSection').value=e.section||'';$('editDeptCost').value=e.deptCost||'';$('editLevel').value=e.level||'O1';$('editNote').value=e.note||'';
  const sel=$('editSupervisor');sel.innerHTML='<option value="">— ไม่มีหัวหน้า / ระดับบนสุด —</option>';
  const displayedSupervisorId=effectiveSupervisorId(e);
  employees.filter(x=>x.id!==e.id).sort((a,b)=>levelRank(a.level)-levelRank(b.level)||displayName(a).localeCompare(displayName(b),'th')).forEach(x=>{const o=document.createElement('option');o.value=x.id;o.textContent=`${displayName(x)} — ${x.position}`;if(x.id===displayedSupervisorId)o.selected=true;sel.appendChild(o);});
}
function descendantsOf(id){const out=new Set();function walk(n){childrenOf(n).forEach(c=>{if(!out.has(c.id)){out.add(c.id);walk(c.id);}})}walk(id);return out;}
function applyEdit(){
  if(ORG_READ_ONLY){showToast('Org Chart หลักถูกล็อกไว้ กรุณาใช้หน้า “สร้างทีม” เพื่อทดลองปรับโครงสร้าง');return;}
  const e=byId(selectedId);if(!e)return;const newSup=$('editSupervisor').value?Number($('editSupervisor').value):null;
  if(newSup===e.id||descendantsOf(e.id).has(newSup)){showToast('เลือกหัวหน้านี้ไม่ได้ เพราะจะทำให้โครงสร้างวนซ้ำ');return;}
  const proposedLevel=$('editLevel').value;
  if(newSup){const sup=byId(newSup);if(!canMapUnder(e,sup,proposedLevel)){showToast(hierarchyRuleMessage({...e,level:proposedLevel},sup));return;}}
  e.name=$('editName').value.trim();e.nickname=$('editNickname').value.trim();e.displayName=displayName(e);e.position=$('editPosition').value.trim();e.department=$('editDepartment').value.trim();e.section=$('editSection').value.trim();e.deptCost=$('editDeptCost').value.trim();e.level=proposedLevel;e.supervisorId=newSup;e.note=$('editNote').value.trim();
  touchEmployee(e.id);
  saveState(false);renderAll();selectEmployee(e.id);showToast('บันทึกข้อมูลและเส้นรายงานแล้ว');
}


function nextEmployeeId(){return employees.reduce((max,e)=>Math.max(max,Number(e.id)||0),0)+1;}
function populateNewSupervisor(){
  const sel=$('newSupervisor');
  sel.innerHTML='<option value="">— ไม่มีหัวหน้า / ระดับบนสุด —</option>';
  employees.slice().sort((a,b)=>levelRank(a.level)-levelRank(b.level)||displayName(a).localeCompare(displayName(b),'th')).forEach(e=>{
    const o=document.createElement('option');o.value=e.id;o.textContent=`${displayName(e)} — ${e.position||'-'}`;sel.appendChild(o);
  });
  if(selectedId&&byId(selectedId))sel.value=String(selectedId);
}
function openEmployeeModal(){
  if(ORG_READ_ONLY){showToast('Org Chart หลักเป็นโหมดดูอย่างเดียว');return;}
  $('newEmployeeCode').value='';$('newName').value='';$('newNickname').value='';$('newPosition').value='';$('newDepartment').value='';$('newSection').value='';$('newDeptCost').value='';$('newLevel').value='S';$('newNote').value='';$('newEmployeeImage').value='';$('newImagePreview').src=DEFAULT_AVATAR;
  populateNewSupervisor();$('employeeModal').hidden=false;setTimeout(()=>$('newEmployeeCode').focus(),0);
}
function closeEmployeeModal(){$('employeeModal').hidden=true;}
function resizeImageFile(file,maxSize=500,quality=.82){
  return new Promise((resolve,reject)=>{
    if(!file){resolve(DEFAULT_AVATAR);return;}
    const reader=new FileReader();reader.onerror=reject;reader.onload=()=>{
      const img=new Image();img.onerror=reject;img.onload=()=>{
        const ratio=Math.min(1,maxSize/Math.max(img.width,img.height));
        const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.width*ratio));canvas.height=Math.max(1,Math.round(img.height*ratio));
        const ctx=canvas.getContext('2d');ctx.drawImage(img,0,0,canvas.width,canvas.height);resolve(canvas.toDataURL('image/jpeg',quality));
      };img.src=reader.result;
    };reader.readAsDataURL(file);
  });
}
async function previewNewEmployeeImage(file){
  try{$('newImagePreview').src=await resizeImageFile(file);}catch(e){showToast('อ่านไฟล์รูปไม่สำเร็จ');$('newEmployeeImage').value='';$('newImagePreview').src=DEFAULT_AVATAR;}
}
function addEmployee(){
  if(ORG_READ_ONLY){showToast('Org Chart หลักเป็นโหมดดูอย่างเดียว');return;}
  const name=$('newName').value.trim(), code=$('newEmployeeCode').value.trim();
  if(!name){showToast('กรุณากรอกชื่อ–นามสกุล');$('newName').focus();return;}
  if(code&&employees.some(e=>String(e.employeeCode||'').trim()===code)){showToast('รหัสพนักงานนี้มีอยู่แล้ว');$('newEmployeeCode').focus();return;}
  const id=nextEmployeeId(), supervisorId=$('newSupervisor').value?Number($('newSupervisor').value):null;
  const employee={id,supervisorId,employeeCode:code||`NEW-${String(id).padStart(3,'0')}`,name,nickname:$('newNickname').value.trim(),department:$('newDepartment').value.trim(),section:$('newSection').value.trim(),level:$('newLevel').value,position:$('newPosition').value.trim(),deptCost:$('newDeptCost').value.trim(),note:$('newNote').value.trim(),image:$('newImagePreview').src||DEFAULT_AVATAR};
  if(supervisorId){const sup=byId(supervisorId);if(!canMapUnder(employee,sup)){showToast(hierarchyRuleMessage(employee,sup));return;}}
  employee.displayName=displayName(employee);employees.push(employee);
  const vals=Object.values(positions),maxX=vals.length?Math.max(...vals.map(p=>Number(p.x||0)+CARD_W)):140;
  const supPos=supervisorId?positions[supervisorId]:null;positions[id]={x:maxX+GAP_X,y:supPos?Number(supPos.y||120)+CARD_H+GAP_Y:120};
  touchEmployee(id);
  saveState(false);closeEmployeeModal();renderAll();selectEmployee(id);focusCard(id);showToast(`เพิ่ม ${displayName(employee)} แล้ว`);
}
function deleteSelectedEmployee(){
  if(ORG_READ_ONLY){showToast('Org Chart หลักเป็นโหมดดูอย่างเดียว');return;}
  const e=byId(selectedId);if(!e)return;
  const direct=childrenOf(e.id),nextSup=e.supervisorId||null;
  const detail=direct.length?`\nลูกทีมโดยตรง ${direct.length} คนจะถูกย้ายไปอยู่ใต้หัวหน้าของคนนี้`:'';
  if(!confirm(`ลบ ${displayName(e)} ออกจาก Org Chart หรือไม่?${detail}`))return;
  direct.forEach(c=>{c.supervisorId=nextSup;touchEmployee(c.id);});
  employees=employees.filter(x=>x.id!==e.id);delete positions[e.id];selectedId=null;
  touchDeleted(e.id);
  saveState(false);renderAll();showToast(`ลบ ${displayName(e)} แล้ว`);
}

function populateFilters(){
  const secVal=$('sectionFilter').value,levVal=$('levelFilter').value;
  const secs=[...new Set(employees.map(e=>e.section||e.department).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'th'));
  $('sectionFilter').innerHTML='<option value="">ทั้งหมด</option>'+secs.map(s=>`<option ${s===secVal?'selected':''}>${escapeHtml(s)}</option>`).join('');
  const levels=[...new Set(employees.map(e=>e.level).filter(Boolean))].sort((a,b)=>levelRank(a)-levelRank(b));
  $('levelFilter').innerHTML='<option value="">ทั้งหมด</option>'+levels.map(s=>`<option ${s===levVal?'selected':''}>${escapeHtml(s)}</option>`).join('');
}
function filteredIds(){const q=$('searchInput').value.trim().toLowerCase(),sec=$('sectionFilter').value,lev=$('levelFilter').value;return new Set(employees.filter(e=>{const text=[displayName(e),e.employeeCode,e.position,e.department,e.section,e.level,e.deptCost].join(' ').toLowerCase();return(!q||text.includes(q))&&(!sec||(e.section||e.department)===sec)&&(!lev||e.level===lev);}).map(e=>e.id));}
function applyFilter(){const ids=filteredIds();document.querySelectorAll('.card').forEach(c=>c.classList.toggle('dim',!ids.has(Number(c.dataset.id))));renderEmployeeList(ids);$('shownCount').textContent=ids.size;}
function clearSearchHighlights(){document.querySelectorAll('.card.search-hit,.emp-list-item.search-hit').forEach(el=>el.classList.remove('search-hit'));}
function highlightSearchResults(ids){
  const set=new Set(ids.map(Number));
  document.querySelectorAll('.card').forEach(c=>c.classList.toggle('search-hit',set.has(Number(c.dataset.id))));
  document.querySelectorAll('.emp-list-item').forEach(c=>c.classList.toggle('search-hit',set.has(Number(c.dataset.id))));
}
function fitCardsToScreen(ids){
  const points=ids.map(id=>positions[id]).filter(Boolean);if(!points.length)return;
  const minX=Math.min(...points.map(p=>p.x)),minY=Math.min(...points.map(p=>p.y));
  const maxX=Math.max(...points.map(p=>p.x+CARD_W)),maxY=Math.max(...points.map(p=>p.y+CARD_H));
  const r=workspace.getBoundingClientRect(),w=Math.max(CARD_W,maxX-minX),h=Math.max(CARD_H,maxY-minY);
  zoom=Math.max(.22,Math.min(.9,Math.min((r.width-110)/w,(r.height-110)/h)));
  panX=(r.width-w*zoom)/2-minX*zoom;panY=(r.height-h*zoom)/2-minY*zoom;applyTransform();scheduleLocalViewSave();
}
function executeEmployeeSearch(){
  const q=$('searchInput').value.trim();clearSearchHighlights();applyFilter();
  if(!q){showToast('กรุณาพิมพ์ชื่อ รหัส หรือตำแหน่งที่ต้องการค้นหา');$('searchInput').focus();return;}
  const ids=[...filteredIds()];
  if(!ids.length){showToast(`ไม่พบพนักงานที่ตรงกับ “${q}”`);return;}
  highlightSearchResults(ids);
  if(ids.length===1){
    const id=ids[0];zoom=Math.max(zoom,.72);selectEmployee(id);focusCard(id);applyTransform();
    showToast(`พบ ${displayName(byId(id))} และเลื่อนไปที่การ์ดแล้ว`);
  }else{
    selectedId=null;updateInspector();fitCardsToScreen(ids);
    showToast(`พบ ${ids.length} รายการ จึงย่อภาพและไฮไลต์การ์ดทั้งหมด`);
  }
}
function renderEmployeeList(ids=filteredIds()){$('employeeList').innerHTML=employees.slice().sort((a,b)=>levelRank(a.level)-levelRank(b.level)||displayName(a).localeCompare(displayName(b),'th')).map(e=>`<div class="emp-list-item ${e.id===selectedId?'active':''} ${ids.has(e.id)?'':'dim'}" data-id="${e.id}"><img src="${e.image||DEFAULT_AVATAR}"><div class="txt"><strong>${escapeHtml(displayName(e))}</strong><span>${escapeHtml(e.level)} • ${escapeHtml(e.position)}</span></div></div>`).join('');document.querySelectorAll('.emp-list-item').forEach(i=>i.addEventListener('click',()=>{selectEmployee(i.dataset.id);focusCard(Number(i.dataset.id));}));}
function updateCounts(){$('totalCount').textContent=employees.length;$('shownCount').textContent=filteredIds().size;}

let _orgRaf=0,_teamRaf=0;
function markZooming(el){el.classList.add('zooming');clearTimeout(el._zt);el._zt=setTimeout(()=>el.classList.remove('zooming'),180);}
function requestOrgTransform(){if(_orgRaf)return;_orgRaf=requestAnimationFrame(()=>{_orgRaf=0;applyTransform();});}
function requestTeamTransform(){if(_teamRaf)return;_teamRaf=requestAnimationFrame(()=>{_teamRaf=0;teamApplyTransform();});}
function applyTransform(){board.style.transform=`translate(${panX}px,${panY}px) scale(${zoom})`;$('zoomLabel').textContent=Math.round(zoom*100)+'%';}
function setZoom(z,center=true){const old=zoom;zoom=Math.max(.18,Math.min(1.5,z));if(center){const r=workspace.getBoundingClientRect(),cx=r.width/2,cy=r.height/2;panX=cx-(cx-panX)*(zoom/old);panY=cy-(cy-panY)*(zoom/old);}applyTransform();scheduleLocalViewSave();}
function focusCard(id){const p=positions[id];if(!p)return;const r=workspace.getBoundingClientRect();panX=r.width/2-(p.x+CARD_W/2)*zoom;panY=r.height/2-(p.y+CARD_H/2)*zoom;applyTransform();scheduleLocalViewSave();}
function focusRootTop(id){const p=positions[id];if(!p)return;const r=workspace.getBoundingClientRect();panX=r.width/2-(p.x+CARD_W/2)*zoom;panY=70-p.y*zoom;applyTransform();scheduleLocalViewSave();}
function fitToScreen(){const vals=Object.values(positions);if(!vals.length)return;const minX=Math.min(...vals.map(p=>p.x)),minY=Math.min(...vals.map(p=>p.y)),maxX=Math.max(...vals.map(p=>p.x+CARD_W)),maxY=Math.max(...vals.map(p=>p.y+CARD_H));const r=workspace.getBoundingClientRect();zoom=Math.max(.18,Math.min(.85,Math.min((r.width-70)/(maxX-minX),(r.height-70)/(maxY-minY))));panX=(r.width-(maxX-minX)*zoom)/2-minX*zoom;panY=(r.height-(maxY-minY)*zoom)/2-minY*zoom;applyTransform();scheduleLocalViewSave();}
workspace.addEventListener('pointerdown',ev=>{if(ev.target.closest('.card'))return;panState={x:ev.clientX,y:ev.clientY,px:panX,py:panY};workspace.setPointerCapture(ev.pointerId);workspace.classList.add('panning');});
workspace.addEventListener('pointermove',ev=>{if(!panState)return;panX=panState.px+(ev.clientX-panState.x);panY=panState.py+(ev.clientY-panState.y);requestOrgTransform();});
workspace.addEventListener('pointerup',()=>{if(panState)scheduleLocalViewSave();panState=null;workspace.classList.remove('panning');});
workspace.addEventListener('pointercancel',()=>{panState=null;workspace.classList.remove('panning');});
workspace.addEventListener('wheel',ev=>{ev.preventDefault();const old=zoom;const factor=ev.deltaY<0?1.1:.9;const rect=workspace.getBoundingClientRect(),mx=ev.clientX-rect.left,my=ev.clientY-rect.top;zoom=Math.max(.18,Math.min(1.5,zoom*factor));panX=mx-(mx-panX)*(zoom/old);panY=my-(my-panY)*(zoom/old);markZooming(workspace);requestOrgTransform();scheduleLocalViewSave();},{passive:false});

function downloadBlob(name,blob){
  const a=document.createElement('a');
  const url=URL.createObjectURL(blob);
  a.href=url;a.download=name;document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1200);
}
function hierarchyExportOrder(){
  const map=new Map(employees.map(e=>[e.id,e]));
  const children=new Map(employees.map(e=>[e.id,[]]));
  const roots=[];
  employees.forEach(e=>{
    if(e.supervisorId && map.has(e.supervisorId)) children.get(e.supervisorId).push(e);
    else roots.push(e);
  });
  const sorter=(a,b)=>levelRank(a.level)-levelRank(b.level)||Number(a.id)-Number(b.id)||displayName(a).localeCompare(displayName(b),'th');
  roots.sort(sorter);children.forEach(list=>list.sort(sorter));
  const result=[],seen=new Set();
  function walk(e,depth,path){
    if(!e||seen.has(e.id))return;
    seen.add(e.id);
    const currentPath=[...path,displayName(e)];
    result.push({employee:e,depth,path:currentPath});
    (children.get(e.id)||[]).forEach(child=>walk(child,depth+1,currentPath));
  }
  roots.forEach(root=>walk(root,0,[]));
  employees.filter(e=>!seen.has(e.id)).sort(sorter).forEach(e=>walk(e,0,[]));
  return result;
}
// รูปพนักงานเป็นไฟล์แยกแล้ว: แปลงเป็น data URL ก่อนใส่ลง Excel (cache ไว้ใช้ซ้ำ)
const _imgDataCache=new Map();
async function imageToDataUrl(src){
  if(!src||String(src).startsWith('data:'))return src;
  if(_imgDataCache.has(src))return _imgDataCache.get(src);
  const job=fetch(src).then(r=>{if(!r.ok)throw new Error(r.status);return r.blob();}).then(blob=>new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>res(fr.result);fr.onerror=rej;fr.readAsDataURL(blob);})).catch(()=>null);
  _imgDataCache.set(src,job);return job;
}
function getExcelImageInfo(src){
  const m=/^data:image\/(png|jpe?g|gif);base64,/i.exec(src||'');
  if(!m)return null;
  let extension=m[1].toLowerCase();
  if(extension==='jpg')extension='jpeg';
  return {base64:src,extension};
}
async function exportOrgExcel(){
  const btn=$('excelBtn');
  if(!window.ExcelJS){showToast('โหลดระบบส่งออก Excel ไม่สำเร็จ');return;}
  btn.disabled=true;btn.textContent='กำลังสร้าง Excel…';showToast('กำลังสร้างไฟล์ Excel พร้อมรูปพนักงาน');
  try{
    const workbook=new window.ExcelJS.Workbook();
    workbook.creator='Org Chart Planner';
    workbook.company='SWOP MART';
    workbook.created=new Date();
    workbook.modified=new Date();
    const ws=workbook.addWorksheet('NEW ORG',{views:[{state:'frozen',ySplit:1,xSplit:3}]});
    const headers=['Employee ID','Supervisor ID','รหัสพนักงาน','Full Name','ชื่อ-สกุล','ชื่อเล่น','Nickname','ฝ่าย','ส่วน','ระดับ','ชื่อตำแหน่ง','Dept-Cost','ชื่อหัวหน้าโดยตรง','ระดับชั้น','สายบังคับบัญชา','รายชื่อลูกน้องโดยตรง','รูปพนักงาน'];
    ws.addRow(headers);
    ws.columns=[
      {key:'id',width:12},{key:'supervisorId',width:14},{key:'employeeCode',width:14},{key:'fullName',width:34},
      {key:'name',width:28},{key:'nickname',width:14},{key:'nicknameBrackets',width:14},{key:'department',width:24},
      {key:'section',width:27},{key:'level',width:10},{key:'position',width:42},{key:'deptCost',width:14},{key:'supervisorName',width:32},
      {key:'depth',width:12},{key:'path',width:62},{key:'children',width:55},{key:'image',width:13}
    ];
    const header=ws.getRow(1);
    header.height=30;
    header.eachCell(cell=>{
      cell.font={bold:true,color:{argb:'FFFFFFFF'},size:11};
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF10233F'}};
      cell.alignment={vertical:'middle',horizontal:'center',wrapText:true};
      cell.border={top:{style:'thin',color:{argb:'FF6B7F99'}},left:{style:'thin',color:{argb:'FF6B7F99'}},bottom:{style:'thin',color:{argb:'FF6B7F99'}},right:{style:'thin',color:{argb:'FF6B7F99'}}};
    });
    const levelColors={M3:'FF7F1D1D',M2:'FFB45309',M1:'FFA16207',M0:'FFCA8A04',O3:'FF1D4ED8',O2:'FF0F766E',O1:'FF475569',S:'FF6B21A8'};
    const ordered=hierarchyExportOrder();
    for(const item of ordered){
      const e=item.employee;
      const supervisor=byId(e.supervisorId);
      const directChildren=employees.filter(x=>x.supervisorId===e.id).sort((a,b)=>levelRank(a.level)-levelRank(b.level)||displayName(a).localeCompare(displayName(b),'th'));
      const indentedName=(item.depth?'    '.repeat(item.depth)+'↳ ':'')+displayName(e);
      const row=ws.addRow([
        String(e.id).padStart(5,'0'),
        e.supervisorId?String(e.supervisorId).padStart(5,'0'):'',
        String(e.employeeCode||'').padStart(5,'0'),
        indentedName,
        e.name||'',
        e.nickname||'',
        e.nickname?`(${e.nickname})`:'',
        e.department||'',
        e.section||'',
        e.level||'',
        e.position||'',
        e.deptCost||'',
        supervisor?displayName(supervisor):'หัวหน้าสูงสุด',
        item.depth,
        item.path.join(' > '),
        directChildren.length?directChildren.map(displayName).join(', '):'',
        ''
      ]);
      row.height=50;
      row.eachCell({includeEmpty:true},(cell,colNumber)=>{
        cell.alignment={vertical:'middle',horizontal:[1,2,3,10,12,14,17].includes(colNumber)?'center':'left',wrapText:true};
        cell.border={top:{style:'hair',color:{argb:'FFD7E0EB'}},left:{style:'hair',color:{argb:'FFD7E0EB'}},bottom:{style:'hair',color:{argb:'FFD7E0EB'}},right:{style:'hair',color:{argb:'FFD7E0EB'}}};
        if(row.number%2===0)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF8FAFC'}};
      });
      const levelCell=row.getCell(10);
      const levelColor=levelColors[e.level];
      if(levelColor){levelCell.fill={type:'pattern',pattern:'solid',fgColor:{argb:levelColor}};levelCell.font={bold:true,color:{argb:'FFFFFFFF'}};}
      const imgInfo=getExcelImageInfo(await imageToDataUrl(e.image));
      if(imgInfo){
        try{
          const imageId=workbook.addImage(imgInfo);
          ws.addImage(imageId,{tl:{col:16.12,row:row.number-0.92},ext:{width:58,height:58},editAs:'oneCell'});
        }catch(imageError){console.warn('ข้ามรูปพนักงาน',e.id,imageError);}
      }
    }
    ws.autoFilter={from:{row:1,column:1},to:{row:ordered.length+1,column:16}};
    ws.pageSetup={orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,margins:{left:0.25,right:0.25,top:0.4,bottom:0.4,header:0.2,footer:0.2}};
    ws.getColumn(1).numFmt='@';ws.getColumn(2).numFmt='@';ws.getColumn(3).numFmt='@';
    ws.getColumn(4).alignment={vertical:'middle',wrapText:true};
    const buffer=await workbook.xlsx.writeBuffer();
    const stamp=new Date().toISOString().slice(0,10);
    downloadBlob(`Org_Chart_${stamp}.xlsx`,new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    showToast('ส่งออก Excel พร้อมรูปและสายบังคับบัญชาแล้ว');
  }catch(error){
    console.error(error);showToast('สร้างไฟล์ Excel ไม่สำเร็จ: '+(error.message||error));
  }finally{
    btn.disabled=false;btn.textContent='ส่งออก Excel';
  }
}

function teamHierarchyExportOrder(plan){
  const members=teamMembers(plan);
  const map=new Map(members.map(e=>[e.id,e]));
  const children=new Map(members.map(e=>[e.id,[]]));
  const roots=[];
  members.forEach(e=>{
    const sup=teamSupervisorOf(e.id,plan);
    if(sup && map.has(sup)) children.get(sup).push(e);
    else roots.push(e);
  });
  const sorter=(a,b)=>levelRank(teamLevelLabel(a,plan))-levelRank(teamLevelLabel(b,plan))||Number(a.id)-Number(b.id)||displayName(a).localeCompare(displayName(b),'th');
  roots.sort(sorter);children.forEach(list=>list.sort(sorter));
  const result=[],seen=new Set();
  function walk(e,depth,path){
    if(!e||seen.has(e.id))return;
    seen.add(e.id);
    const currentPath=[...path,displayName(e)];
    result.push({employee:e,depth,path:currentPath});
    (children.get(e.id)||[]).forEach(child=>walk(child,depth+1,currentPath));
  }
  roots.forEach(root=>walk(root,0,[]));
  members.filter(e=>!seen.has(e.id)).sort(sorter).forEach(e=>walk(e,0,[]));
  return result;
}
async function exportTeamExcel(){
  const btn=$('excelBtn');
  const plan=currentTeam();
  if(!plan){showToast('ยังไม่ได้เลือกทีมจำลอง กรุณาเลือก/สร้างทีมทางซ้ายก่อนส่งออก');return;}
  if(!plan.memberIds.length){showToast(`ทีม "${plan.name}" ยังไม่มีสมาชิก`);return;}
  if(!window.ExcelJS){showToast('โหลดระบบส่งออก Excel ไม่สำเร็จ');return;}
  btn.disabled=true;btn.textContent='กำลังสร้าง Excel…';showToast(`กำลังสร้างไฟล์ Excel ของทีม "${plan.name}"`);
  try{
    const workbook=new window.ExcelJS.Workbook();
    workbook.creator='Org Chart Planner';workbook.company='SWOP MART';workbook.created=new Date();workbook.modified=new Date();
    const sheetName=(plan.name||'ทีมจำลอง').replace(/[\\/*?:[\]]/g,' ').slice(0,31)||'ทีมจำลอง';
    const ws=workbook.addWorksheet(sheetName,{views:[{state:'frozen',ySplit:1,xSplit:3}]});
    const headers=['Employee ID','รหัสพนักงาน','Full Name','ชื่อ-สกุล','ชื่อเล่น','ตำแหน่งในทีมจำลอง','ระดับในทีมจำลอง','ชื่อหัวหน้าโดยตรง (ในทีมนี้)','สายบังคับบัญชาในทีม','รายชื่อลูกทีมโดยตรง (ในทีมนี้)','หมายเหตุ','รูปพนักงาน'];
    ws.addRow(headers);
    ws.columns=[
      {key:'id',width:12},{key:'employeeCode',width:14},{key:'fullName',width:34},
      {key:'name',width:28},{key:'nickname',width:14},{key:'position',width:36},{key:'level',width:16},
      {key:'supervisorName',width:32},{key:'path',width:55},{key:'children',width:50},{key:'note',width:28},{key:'image',width:13}
    ];
    const header=ws.getRow(1);
    header.height=30;
    header.eachCell(cell=>{
      cell.font={bold:true,color:{argb:'FFFFFFFF'},size:11};
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF15803D'}};
      cell.alignment={vertical:'middle',horizontal:'center',wrapText:true};
      cell.border={top:{style:'thin',color:{argb:'FF6B7F99'}},left:{style:'thin',color:{argb:'FF6B7F99'}},bottom:{style:'thin',color:{argb:'FF6B7F99'}},right:{style:'thin',color:{argb:'FF6B7F99'}}};
    });
    const levelColors={M3:'FF7F1D1D',M2:'FFB45309',M1:'FFA16207',M0:'FFCA8A04',O3:'FF1D4ED8',O2:'FF0F766E',O1:'FF475569',S:'FF6B21A8'};
    const ordered=teamHierarchyExportOrder(plan);
    for(const item of ordered){
      const e=item.employee;
      const supId=teamSupervisorOf(e.id,plan);
      const supervisor=supId?byId(supId):null;
      const directChildren=teamChildrenOf(e.id,plan).sort((a,b)=>levelRank(teamLevelLabel(a,plan))-levelRank(teamLevelLabel(b,plan))||displayName(a).localeCompare(displayName(b),'th'));
      const indentedName=(item.depth?'    '.repeat(item.depth)+'↳ ':'')+displayName(e);
      const level=teamLevelLabel(e,plan);
      const row=ws.addRow([
        String(e.id).padStart(5,'0'),
        String(e.employeeCode||'').padStart(5,'0'),
        indentedName,
        e.name||'',
        e.nickname||'',
        teamPositionLabel(e,plan),
        level,
        supervisor?displayName(supervisor):'หัวหน้าทีม / บนสุดของทีมนี้',
        item.path.join(' > '),
        directChildren.length?directChildren.map(displayName).join(', '):'',
        plan.overrides?.[e.id]?.note||'',
        ''
      ]);
      row.height=50;
      row.eachCell({includeEmpty:true},(cell,colNumber)=>{
        cell.alignment={vertical:'middle',horizontal:[1,2,7].includes(colNumber)?'center':'left',wrapText:true};
        cell.border={top:{style:'hair',color:{argb:'FFD7E0EB'}},left:{style:'hair',color:{argb:'FFD7E0EB'}},bottom:{style:'hair',color:{argb:'FFD7E0EB'}},right:{style:'hair',color:{argb:'FFD7E0EB'}}};
        if(row.number%2===0)cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFF8FAFC'}};
      });
      const levelCell=row.getCell(7);
      const levelColor=levelColors[level];
      if(levelColor){levelCell.fill={type:'pattern',pattern:'solid',fgColor:{argb:levelColor}};levelCell.font={bold:true,color:{argb:'FFFFFFFF'}};}
      const imgInfo=getExcelImageInfo(await imageToDataUrl(e.image));
      if(imgInfo){
        try{
          const imageId=workbook.addImage(imgInfo);
          ws.addImage(imageId,{tl:{col:11.12,row:row.number-0.92},ext:{width:58,height:58},editAs:'oneCell'});
        }catch(imageError){console.warn('ข้ามรูปพนักงาน',e.id,imageError);}
      }
    }
    ws.autoFilter={from:{row:1,column:1},to:{row:ordered.length+1,column:12}};
    ws.pageSetup={orientation:'landscape',fitToPage:true,fitToWidth:1,fitToHeight:0,margins:{left:0.25,right:0.25,top:0.4,bottom:0.4,header:0.2,footer:0.2}};
    ws.getColumn(1).numFmt='@';ws.getColumn(2).numFmt='@';
    ws.getColumn(3).alignment={vertical:'middle',wrapText:true};
    const buffer=await workbook.xlsx.writeBuffer();
    const stamp=new Date().toISOString().slice(0,10);
    const safeName=(plan.name||'ทีมจำลอง').normalize('NFC').replace(/[\\/*?:[\]<>|"]/g,'').trim().replace(/\s+/g,'_')||'Team';
    downloadBlob(`Team_${safeName}_${stamp}.xlsx`,new Blob([buffer],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    showToast(`ส่งออก Excel ของทีม "${plan.name}" แล้ว`);
  }catch(error){
    console.error(error);showToast('สร้างไฟล์ Excel ไม่สำเร็จ: '+(error.message||error));
  }finally{
    btn.disabled=false;btn.textContent='ส่งออก Excel';
  }
}
// ปุ่ม "ส่งออก Excel" ตัวเดียวในแถบด้านบน แต่ทำงานต่างกันตามแท็บที่เปิดอยู่:
// อยู่หน้า Org Chart หลัก -> export ผังทั้งบริษัท / อยู่หน้าสร้างทีม -> export เฉพาะทีมจำลองที่เลือกอยู่
async function exportExcel(){
  if(mainView==='team') return exportTeamExcel();
  return exportOrgExcel();
}
function loadFloorMapState(fm){
  fm=fm||{};
  floorZoneOverrides=fm.floorZoneOverrides||{};
  customZones=fm.customZones||{};
  removedZoneIds=fm.removedZoneIds||[];
  zoneAssignments=fm.zoneAssignments||{};
  activeZoneId=null;
}
function zonesForFloor(floorId){
  const floor=FLOOR_DATA.find(f=>f.id===floorId); if(!floor) return [];
  const preset=floor.zones.map(z=>({...z,...(floorZoneOverrides[z.id]||{})}));
  const custom=(customZones[floorId]||[]).map(z=>({...z,...(floorZoneOverrides[z.id]||{})}));
  return preset.concat(custom).filter(z=>!removedZoneIds.includes(z.id));
}
function findZone(zoneId){
  for(const floor of FLOOR_DATA){
    const z=zonesForFloor(floor.id).find(z=>z.id===zoneId);
    if(z) return {zone:z,floorId:floor.id};
  }
  return null;
}
function nextCustomZoneNum(floorId){
  const all=(customZones[floorId]||[]).length + FLOOR_DATA.find(f=>f.id===floorId).zones.length;
  return all+1;
}
function renderFloorTabs(){
  $('floorTabs').innerHTML=FLOOR_DATA.map(f=>`<button class="floor-tab ${f.id===activeFloorId?'active':''}" data-fid="${f.id}">${escapeHtml(f.label)}</button>`).join('');
  document.querySelectorAll('.floor-tab').forEach(b=>b.addEventListener('click',()=>switchFloor(b.dataset.fid)));
}
function switchFloor(floorId){
  activeFloorId=floorId; activeZoneId=null; floorZoom=1;
  renderFloorView();
}
function renderFloorView(){
  const floor=FLOOR_DATA.find(f=>f.id===activeFloorId)||FLOOR_DATA[0];
  activeFloorId=floor.id;
  renderFloorTabs();
  $('floorSub').textContent=floor.sub||'';
  $('floorImg').src=floor.image;
  applyFloorZoom();
  renderFloorBackground();
  renderZoneList();
  renderZonePins();
  renderZoneInspector();
}
function applyFloorZoom(){ $('floorStage').style.transform=`scale(${floorZoom})`; $('floorZoomLabel').textContent=Math.round(floorZoom*100)+'%'; }
function renderFloorBackground(){
  const render=FLOOR_RENDER_DATA[activeFloorId];
  $('floorView').classList.add('is-floor-3d');
  $('floorRender').hidden=false;
  const img=$('floorRenderImg');
  if(render){
    img.hidden=false;
    img.alt='ภาพจำลองวัสดุและแสงเงาของคลังสินค้า '+(FLOOR_DATA.find(f=>f.id===activeFloorId)?.label||'');
    img.style.left=render.left+'%';img.style.top=render.top+'%';
    img.style.width=render.width+'%';img.style.height=render.height+'%';
    if(img.getAttribute('src')!==render.image)img.src=render.image;
  }
}
function renderZoneList(){
  const zones=zonesForFloor(activeFloorId);
  $('zoneList').innerHTML=zones.map(z=>{
    const count=(zoneAssignments[z.id]||[]).length;
    return `<div class="zone-list-item ${z.id===activeZoneId?'active':''}" data-zid="${z.id}"><span class="zone-dot" style="background:${z.color||'#cbd5e1'}"></span><span class="zn">${escapeHtml(z.name)}</span><span class="zone-count">${count}</span></div>`;
  }).join('') || '<div class="empty-state">ยังไม่มีโซนในชั้นนี้</div>';
  document.querySelectorAll('.zone-list-item').forEach(i=>i.addEventListener('click',()=>selectZone(i.dataset.zid)));
}
function renderZonePins(){
  const zones=zonesForFloor(activeFloorId);
  $('zonePins').innerHTML=zones.map(z=>{
    const count=(zoneAssignments[z.id]||[]).length;
    return `<div class="zone-pin ${z.id===activeZoneId?'selected':''}" data-zid="${z.id}" style="left:${z.x}%;top:${z.y}%">
      <div class="pin-dot">${count>0?count:''}</div>
      <div class="pin-label">${escapeHtml(z.name)}</div>
    </div>`;
  }).join('');
  document.querySelectorAll('.zone-pin').forEach(p=>{
    p.addEventListener('pointerdown',ev=>startZoneDrag(ev,p));
  });
}
function startZoneDrag(ev,pinEl){
  ev.preventDefault();
  const zoneId=pinEl.dataset.zid;
  const stageRect=$('floorStage').getBoundingClientRect();
  let moved=false;
  const startX=ev.clientX, startY=ev.clientY;
  pinEl.setPointerCapture(ev.pointerId);
  pinEl.classList.add('dragging');
  function onMove(e){
    const dx=e.clientX-startX, dy=e.clientY-startY;
    if(Math.abs(dx)>4||Math.abs(dy)>4) moved=true;
    if(!moved) return;
    let x=((e.clientX-stageRect.left)/stageRect.width)*100;
    let y=((e.clientY-stageRect.top)/stageRect.height)*100;
    x=Math.max(0,Math.min(100,x)); y=Math.max(0,Math.min(100,y));
    pinEl.style.left=x+'%'; pinEl.style.top=y+'%';
    pinEl._newPos={x,y};
  }
  function onUp(e){
    pinEl.removeEventListener('pointermove',onMove);
    pinEl.removeEventListener('pointerup',onUp);
    pinEl.classList.remove('dragging');
    if(moved && pinEl._newPos){
      floorZoneOverrides[zoneId]={...(floorZoneOverrides[zoneId]||{}),x:pinEl._newPos.x,y:pinEl._newPos.y};
      saveState(false);
    } else {
      selectZone(zoneId);
    }
    pinEl._newPos=null;
  }
  pinEl.addEventListener('pointermove',onMove);
  pinEl.addEventListener('pointerup',onUp);
}
function selectZone(zoneId){
  activeZoneId=zoneId;
  renderZoneList(); renderZonePins(); renderZoneInspector();
}
function renderZoneInspector(){
  if(!activeZoneId){ $('zoneInspectorEmpty').hidden=false; $('zoneInspectorForm').hidden=true; return; }
  const found=findZone(activeZoneId);
  if(!found){ activeZoneId=null; $('zoneInspectorEmpty').hidden=false; $('zoneInspectorForm').hidden=true; return; }
  const {zone}=found;
  $('zoneInspectorEmpty').hidden=true; $('zoneInspectorForm').hidden=false;
  const assignedIds=zoneAssignments[zone.id]||[];
  const q=zoneSearchQuery.trim().toLowerCase();
  const list=employees.filter(e=>{
    if(!q) return true;
    return [displayName(e),e.employeeCode,e.position,e.department,e.section].join(' ').toLowerCase().includes(q);
  }).sort((a,b)=>{
    const ai=assignedIds.includes(a.id)?0:1, bi=assignedIds.includes(b.id)?0:1;
    return ai-bi || displayName(a).localeCompare(displayName(b),'th');
  });
  $('zoneInspectorForm').innerHTML=`
    <div class="field"><label>ชื่อโซน</label><input id="zoneNameInput" value="${escapeHtml(zone.name)}"></div>
    <div class="action-row"><button class="primary" id="zoneSaveNameBtn">บันทึกชื่อ</button><button class="danger" id="zoneDeleteBtn">ลบโซนนี้</button></div>
    <div class="field"><label>คนในโซนนี้ (${assignedIds.length})</label><input id="zoneEmpSearch" placeholder="ค้นหาพนักงานเพื่อติ๊กเลือก..." value="${escapeHtml(zoneSearchQuery)}"></div>
    <div class="zone-emp-checklist" id="zoneEmpChecklist">${list.length?list.map(e=>{
      const checked=assignedIds.includes(e.id);
      return `<label class="zone-emp-check-row ${checked?'checked':''}"><input type="checkbox" data-eid="${e.id}" ${checked?'checked':''}><img src="${e.image||DEFAULT_AVATAR}" loading="lazy" decoding="async"><div class="txt"><strong>${escapeHtml(displayName(e))}</strong><span>${escapeHtml(e.level||'')} • ${escapeHtml(e.position||'')}</span></div></label>`;
    }).join(''):'<div class="empty-state">ไม่พบพนักงานที่ค้นหา</div>'}</div>`;
  $('zoneNameInput').addEventListener('keydown',e=>{if(e.key==='Enter')saveZoneName();});
  $('zoneSaveNameBtn').onclick=saveZoneName;
  $('zoneDeleteBtn').onclick=()=>deleteZone(zone.id);
  $('zoneEmpSearch').oninput=e=>{zoneSearchQuery=e.target.value;renderZoneInspector();$('zoneEmpSearch').focus();$('zoneEmpSearch').setSelectionRange(zoneSearchQuery.length,zoneSearchQuery.length);};
  document.querySelectorAll('#zoneEmpChecklist input[type=checkbox]').forEach(cb=>cb.addEventListener('change',()=>{
    const id=Number(cb.dataset.eid);
    if(cb.checked) addPersonToZone(zone.id,id,false); else removePersonFromZone(zone.id,id,false);
    renderZoneList(); renderZonePins(); renderZoneInspector();
  }));
}
let zoneSearchQuery='';
function saveZoneName(){
  const name=$('zoneNameInput').value.trim(); if(!name||!activeZoneId) return;
  floorZoneOverrides[activeZoneId]={...(floorZoneOverrides[activeZoneId]||{}),name};
  saveState(false); renderZoneList(); renderZonePins(); renderZoneInspector(); showToast('บันทึกชื่อโซนแล้ว');
}
function deleteZone(zoneId){
  if(!confirm('ลบโซนนี้ออกจากแผนผังหรือไม่? (รายชื่อคนในโซนจะถูกล้างด้วย)')) return;
  removedZoneIds.push(zoneId);
  delete zoneAssignments[zoneId];
  activeZoneId=null;
  saveState(false); renderZoneList(); renderZonePins(); renderZoneInspector(); showToast('ลบโซนแล้ว');
}
function addPersonToZone(zoneId,empId,rerender=true){
  if(!zoneAssignments[zoneId]) zoneAssignments[zoneId]=[];
  if(!zoneAssignments[zoneId].includes(empId)) zoneAssignments[zoneId].push(empId);
  saveState(false); if(rerender){renderZoneList(); renderZonePins(); renderZoneInspector();} showToast('เพิ่มคนเข้าโซนแล้ว');
}
function removePersonFromZone(zoneId,empId,rerender=true){
  zoneAssignments[zoneId]=(zoneAssignments[zoneId]||[]).filter(id=>id!==empId);
  saveState(false); if(rerender){renderZoneList(); renderZonePins(); renderZoneInspector();} showToast('นำออกจากโซนแล้ว');
}
function toggleAddZoneMode(force){
  const nextMode=force!==undefined ? force : !floorAddMode;
  floorAddMode = nextMode;
  $('floorStageWrap').classList.toggle('addmode',floorAddMode);
  $('addZoneBtn').classList.toggle('active-mode',floorAddMode);
  $('addZoneBtn').textContent = floorAddMode ? 'คลิกบนแผนที่เพื่อวางโซน (กดอีกครั้งเพื่อยกเลิก)' : '＋ เพิ่มโซนใหม่';
}
$('floorRenderImg').onerror=()=>{
  const render=FLOOR_RENDER_DATA[activeFloorId];
  if(render&&$('floorRenderImg').getAttribute('src')===render.image){
    $('floorRenderImg').hidden=true;
    showToast('โหลดภาพคลังไม่สำเร็จ กรุณารีเฟรชหน้าเว็บ');
  }
};
$('addZoneBtn').onclick=()=>toggleAddZoneMode();
$('floorStage').addEventListener('click',ev=>{
  if(!floorAddMode) return;
  if(ev.target.closest('.zone-pin')) return;
  const rect=$('floorStage').getBoundingClientRect();
  const x=Math.max(0,Math.min(100,((ev.clientX-rect.left)/rect.width)*100));
  const y=Math.max(0,Math.min(100,((ev.clientY-rect.top)/rect.height)*100));
  const name=prompt('ตั้งชื่อโซนใหม่:','โซน '+nextCustomZoneNum(activeFloorId));
  toggleAddZoneMode(false);
  if(!name) return;
  const id='custom_'+activeFloorId+'_'+Date.now();
  if(!customZones[activeFloorId]) customZones[activeFloorId]=[];
  customZones[activeFloorId].push({id,name,x,y,color:'#93c5fd'});
  saveState(false); renderZoneList(); renderZonePins(); selectZone(id);
  showToast('เพิ่มโซนใหม่แล้ว');
});
$('floorZoomInBtn').onclick=()=>{floorZoom=Math.min(2.5,floorZoom*1.15);applyFloorZoom();};
$('floorZoomOutBtn').onclick=()=>{floorZoom=Math.max(.3,floorZoom/1.15);applyFloorZoom();};
$('floorZoomResetBtn').onclick=()=>{floorZoom=1;applyFloorZoom();};
$('floorAddEmployeeBtn').onclick=openEmployeeModal;
let mainView='org';
function switchMainView(view){
  mainView=view;
  ['tabOrgBtn','tabFloorBtn','tabTeamBtn'].forEach(id=>$(id).classList.remove('active'));
  $('orgView').hidden=view!=='org';$('floorView').hidden=view!=='floor';$('teamView').hidden=view!=='team';
  if(view==='org')$('tabOrgBtn').classList.add('active');
  if(view==='floor'){$('tabFloorBtn').classList.add('active');renderFloorView();}
  if(view==='team'){$('tabTeamBtn').classList.add('active');renderTeamView();}
}
$('tabOrgBtn').onclick=()=>switchMainView('org');
$('tabFloorBtn').onclick=()=>switchMainView('floor');
$('tabTeamBtn').onclick=()=>switchMainView('team');

/* =============== TEAM ORG CHART SIMULATOR =============== */
function uid(prefix='id'){return prefix+'_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7)}
function createTeamPlan(name='ทีมใหม่'){
  return {id:uid('team'),name,objective:'',department:'',status:'draft',createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),memberIds:[],leaderId:null,supervisors:{},positions:{},overrides:{},view:{zoom:.55,panX:35,panY:25},layoutMode:'tree'};
}
function normalizeTeamPlan(p){
  const raw=p||{}, plan={...createTeamPlan(raw.name||'ทีมจำลอง'),...raw};
  plan.id=String(plan.id||uid('team'));plan.name=String(plan.name||'ทีมจำลอง');plan.objective=String(plan.objective||'');plan.department=String(plan.department||'');plan.status=['draft','review','approved','cancelled'].includes(plan.status)?plan.status:'draft';
  let ids=Array.isArray(raw.memberIds)?raw.memberIds.map(Number).filter(id=>byId(id)):[];
  if(!ids.length&&(raw.leaderId||Array.isArray(raw.roles))){
    if(raw.leaderId&&byId(raw.leaderId))ids.push(Number(raw.leaderId));
    (raw.roles||[]).forEach(r=>(r.assignedIds||[]).forEach(id=>{id=Number(id);if(byId(id))ids.push(id);}));
  }
  plan.memberIds=[...new Set(ids)];plan.supervisors={};plan.positions={};plan.overrides={};
  const rawSup=raw.supervisors||{};const memberSet=new Set(plan.memberIds);
  plan.memberIds.forEach(id=>{const sup=Number(rawSup[id]??rawSup[String(id)]??0);plan.supervisors[id]=sup&&memberSet.has(sup)&&sup!==id?sup:null;});
  if(raw.leaderId&&memberSet.has(Number(raw.leaderId))){
    const leader=Number(raw.leaderId);plan.supervisors[leader]=null;
    if(!Object.keys(rawSup).length)(raw.roles||[]).forEach(r=>(r.assignedIds||[]).forEach(id=>{id=Number(id);if(memberSet.has(id)&&id!==leader)plan.supervisors[id]=leader;}));
  }
  plan.memberIds.forEach(id=>{const p0=raw.positions?.[id]||raw.positions?.[String(id)];if(p0)plan.positions[id]={x:Number(p0.x)||0,y:Number(p0.y)||0};const o=raw.overrides?.[id]||raw.overrides?.[String(id)];if(o)plan.overrides[id]={position:String(o.position||''),level:TEAM_LEVELS.includes(o.level)?o.level:'',note:String(o.note||'')};});
  plan.view={zoom:Number(raw.view?.zoom)||.55,panX:Number.isFinite(Number(raw.view?.panX))?Number(raw.view.panX):35,panY:Number.isFinite(Number(raw.view?.panY))?Number(raw.view.panY):25};plan.layoutMode=raw.layoutMode==='rows'?'rows':'tree';
  plan.leaderId=Number(raw.leaderId||0)||null;
  ensureSingleTeamLeader(plan,false);
  return plan;
}
function loadTeamPlanState(saved){
  teamPlans=Array.isArray(saved)?saved.map(normalizeTeamPlan):[];
  if(!teamPlans.some(p=>p.id===activeTeamId))activeTeamId=teamPlans[0]?.id||null;
  const p=currentTeam();if(!p||!p.memberIds.includes(Number(selectedTeamMemberId)))selectedTeamMemberId=null;
}
function currentTeam(){return teamPlans.find(p=>p.id===activeTeamId)||null}
function teamMembers(plan=currentTeam()){return plan?plan.memberIds.map(byId).filter(Boolean):[]}
function teamHasMember(id,plan=currentTeam()){return !!plan&&plan.memberIds.includes(Number(id))}
function teamSupervisorOf(id,plan=currentTeam()){if(!plan)return null;const v=plan.supervisors[id]??plan.supervisors[String(id)];return v==null?null:Number(v)}
function teamChildrenOf(id,plan=currentTeam()){return teamMembers(plan).filter(e=>teamSupervisorOf(e.id,plan)===Number(id))}
function teamDescendantsOf(id,plan=currentTeam()){const out=new Set();function walk(n){teamChildrenOf(n,plan).forEach(c=>{if(!out.has(c.id)){out.add(c.id);walk(c.id);}})}walk(Number(id));return out}
function teamPositionLabel(e,plan=currentTeam()){return plan?.overrides?.[e.id]?.position||e.position||'-'}
function teamLevelLabel(e,plan=currentTeam()){return plan?.overrides?.[e.id]?.level||e.level||'O1'}
function teamStatusLabel(v){return ({draft:'ร่าง',review:'รอตรวจสอบ',approved:'อนุมัติ',cancelled:'ยกเลิก'})[v]||'ร่าง'}
function teamLevelColor(level){return ({M3:'#7f1d1d',M2:'#b45309',M1:'#a16207',M0:'#ca8a04',O3:'#1d4ed8',O2:'#0f766e',O1:'#475569',S:'#6b21a8'})[level]||'#64748b'}
function teamBuildTree(plan=currentTeam()){
  const members=teamMembers(plan),map=new Map(members.map(e=>[e.id,[]])),roots=[];
  members.forEach(e=>{const sup=teamSupervisorOf(e.id,plan);if(sup&&map.has(sup))map.get(sup).push(e.id);else roots.push(e.id)});
  const sorter=(a,b)=>{const A=byId(a),B=byId(b);return levelRank(teamLevelLabel(A,plan))-levelRank(teamLevelLabel(B,plan))||displayName(A).localeCompare(displayName(B),'th')};
  map.forEach(arr=>arr.sort(sorter));roots.sort(sorter);return {map,roots};
}
// ส่งออกสมาชิกของทีมที่เลือกเป็นพีระมิดจริง: ชั้นบนแคบและชั้นล่างกว้างขึ้นตามลำดับ
async function exportTeamAsImage(){
  const plan=currentTeam(),btn=$('exportTeamImageBtn');
  if(!plan){showToast('กรุณาเลือกทีมก่อน');return;}
  if(!plan.memberIds.length){showToast('ทีมนี้ยังไม่มีสมาชิก เพิ่มคนก่อนส่งออก');return;}
  const oldLabel=btn?.textContent;
  if(btn){btn.disabled=true;btn.textContent='กำลังสร้างพีระมิด…';}
  showToast('กำลังสร้างภาพพีระมิดจากข้อมูลทีม…');
  try{
    const members=teamMembers(plan),images={};
    await Promise.all(members.map(employee=>new Promise(resolve=>{
      const img=new Image(),src=employee.image||DEFAULT_AVATAR;
      if(!String(src).startsWith('data:'))img.crossOrigin='anonymous';
      img.onload=()=>{images[employee.id]=img;resolve();};
      img.onerror=()=>resolve();img.src=src;
    })));

    const byLevel={};TEAM_LEVELS.forEach(level=>byLevel[level]=[]);
    members.forEach(employee=>{const level=teamLevelLabel(employee,plan);(byLevel[level]||(byLevel[level]=[])).push(employee);});
    const levels=TEAM_LEVELS.filter(level=>byLevel[level]?.length);
    if(!levels.length){showToast('ไม่มีข้อมูลระดับให้วาดพีระมิด');return;}
    levels.forEach(level=>byLevel[level].sort((a,b)=>{
      if(Number(a.id)===Number(plan.leaderId))return -1;
      if(Number(b.id)===Number(plan.leaderId))return 1;
      return displayName(a).localeCompare(displayName(b),'th');
    }));

    const maxCount=Math.max(...levels.map(level=>byLevel[level].length));
    const cardW=122,cardH=128,cardGap=13,rowGap=12,maxCols=14;
    const pad=54,labelW=164,headerH=178,footerH=72,bandGap=9;
    const canvasW=Math.max(1500,Math.min(2380,520+Math.min(maxCount,maxCols)*(cardW+cardGap)));
    const shapeMaxW=canvasW-pad*2-labelW,tierCount=levels.length;
    const firstRatio=tierCount===1?1:Math.min(.68,Math.max(.38,.78-.065*tierCount));
    const widths=levels.map((level,index)=>Math.round(shapeMaxW*(tierCount===1?1:firstRatio+(1-firstRatio)*(index/(tierCount-1)))));
    const groups=levels.map((level,index)=>{
      const topW=index===0?Math.max(260,Math.round(widths[index]*.58)):widths[index-1];
      const bottomW=widths[index],usableW=Math.max(cardW,Math.round((topW+bottomW)/2)-24);
      const cols=Math.max(1,Math.min(maxCols,Math.floor((usableW+cardGap)/(cardW+cardGap))));
      const rows=Math.ceil(byLevel[level].length/cols);
      return {level,people:byLevel[level],topW,bottomW,cols,rows,height:72+rows*(cardH+rowGap)};
    });
    const canvasH=headerH+pad/2+groups.reduce((sum,group)=>sum+group.height,0)+bandGap*(groups.length-1)+footerH;
    const scale=canvasH>5200?1:1.6,canvas=document.createElement('canvas');
    canvas.width=Math.round(canvasW*scale);canvas.height=Math.round(canvasH*scale);
    const ctx=canvas.getContext('2d');ctx.scale(scale,scale);
    const colors={M3:'#b42336',M2:'#ef8b2c',M1:'#f0b43c',M0:'#d7a92f',O3:'#2da787',O2:'#27adac',O1:'#499ee6',S:'#6878d8'};
    const roundRect=(x,y,w,h,r)=>{const rr=Math.min(r,w/2,h/2);ctx.beginPath();ctx.moveTo(x+rr,y);ctx.arcTo(x+w,y,x+w,y+h,rr);ctx.arcTo(x+w,y+h,x,y+h,rr);ctx.arcTo(x,y+h,x,y,rr);ctx.arcTo(x,y,x+w,y,rr);ctx.closePath();};
    const fitText=(value,maxWidth,font,minSize=8)=>{
      let size=Number((font.match(/(\d+(?:\.\d+)?)px/)||[])[1]||12),valueText=String(value||'-');
      const fontAt=current=>font.replace(/\d+(?:\.\d+)?px/,`${current}px`);ctx.font=fontAt(size);
      while(size>minSize&&ctx.measureText(valueText).width>maxWidth){size-=.5;ctx.font=fontAt(size);}
      if(ctx.measureText(valueText).width<=maxWidth)return valueText;
      while(valueText.length>1&&ctx.measureText(valueText+'…').width>maxWidth)valueText=valueText.slice(0,-1);
      return valueText+'…';
    };
    const drawCover=(img,x,y,w,h)=>{
      if(!img){ctx.fillStyle='#e7edf5';ctx.fillRect(x,y,w,h);return;}
      const imageRatio=img.width/img.height,boxRatio=w/h;let sx=0,sy=0,sw=img.width,sh=img.height;
      if(imageRatio>boxRatio){sw=img.height*boxRatio;sx=(img.width-sw)/2;}else{sh=img.width/boxRatio;sy=Math.max(0,(img.height-sh)*.18);}
      ctx.drawImage(img,sx,sy,sw,sh,x,y,w,h);
    };

    ctx.fillStyle='#f4f7fb';ctx.fillRect(0,0,canvasW,canvasH);
    const header=ctx.createLinearGradient(0,0,canvasW,headerH);header.addColorStop(0,'#091426');header.addColorStop(.62,'#17365f');header.addColorStop(1,'#235581');
    ctx.fillStyle=header;ctx.fillRect(0,0,canvasW,headerH);
    ctx.fillStyle='rgba(255,255,255,.08)';ctx.beginPath();ctx.arc(canvasW-90,-20,240,0,Math.PI*2);ctx.fill();
    ctx.fillStyle='#fff';ctx.font='800 34px "Noto Sans Thai",Tahoma,sans-serif';ctx.textAlign='left';ctx.fillText(plan.name||'ทีมจำลอง',pad,61);
    ctx.fillStyle='#b9d6f4';ctx.font='500 16px "Noto Sans Thai",Tahoma,sans-serif';
    const subtitle=[plan.department,plan.objective].filter(Boolean).join(' • ')||'โครงสร้างทีมตามระดับพนักงาน';
    ctx.fillText(fitText(subtitle,canvasW-pad*2-360,'500 16px "Noto Sans Thai",Tahoma,sans-serif',11),pad,91);
    ctx.fillStyle='rgba(255,255,255,.12)';roundRect(pad,113,198,39,20);ctx.fill();
    ctx.fillStyle='#fff';ctx.font='700 14px "Noto Sans Thai",Tahoma,sans-serif';ctx.fillText(`สมาชิกทั้งหมด  ${members.length} คน`,pad+18,138);
    ctx.fillStyle='rgba(77,226,184,.16)';roundRect(pad+212,113,176,39,20);ctx.fill();
    ctx.fillStyle='#81f0cf';ctx.fillText(`สถานะ  ${teamStatusLabel(plan.status)}`,pad+230,138);
    ctx.fillStyle='#c7d7ea';ctx.font='500 13px "Noto Sans Thai",Tahoma,sans-serif';ctx.textAlign='right';
    ctx.fillText(new Date().toLocaleDateString('th-TH',{year:'numeric',month:'long',day:'numeric'}),canvasW-pad,138);ctx.textAlign='left';

    const centerX=pad+labelW+shapeMaxW/2;let y=headerH+pad/2;
    groups.forEach((group,index)=>{
      const color=colors[group.level]||'#64748b';
      const leftTop=centerX-group.topW/2,rightTop=centerX+group.topW/2,leftBottom=centerX-group.bottomW/2,rightBottom=centerX+group.bottomW/2;
      ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(leftTop,y);ctx.lineTo(rightTop,y);ctx.lineTo(rightBottom,y+group.height);ctx.lineTo(leftBottom,y+group.height);ctx.closePath();ctx.fill();
      ctx.strokeStyle='rgba(255,255,255,.72)';ctx.lineWidth=3;ctx.stroke();
      const labelY=y+group.height/2-29;ctx.fillStyle=color;roundRect(pad,labelY,112,58,14);ctx.fill();
      ctx.fillStyle='#fff';ctx.font='800 20px "Noto Sans Thai",Tahoma,sans-serif';ctx.textAlign='center';ctx.fillText(group.level,pad+56,labelY+25);
      ctx.font='600 12px "Noto Sans Thai",Tahoma,sans-serif';ctx.fillText(`${group.people.length} คน`,pad+56,labelY+44);
      ctx.fillStyle='#7b8da4';ctx.font='600 11px "Noto Sans Thai",Tahoma,sans-serif';ctx.fillText(index===0?'ระดับสูงสุด':'ระดับทีม',pad+56,labelY+75);ctx.textAlign='left';

      const contentH=group.rows*cardH+(group.rows-1)*rowGap;let cardY=y+(group.height-contentH)/2;
      for(let row=0;row<group.rows;row++){
        const rowPeople=group.people.slice(row*group.cols,(row+1)*group.cols),rowW=rowPeople.length*cardW+(rowPeople.length-1)*cardGap;
        let cardX=centerX-rowW/2;
        rowPeople.forEach(employee=>{
          const leader=Number(plan.leaderId)===Number(employee.id),avatar=54,avatarX=cardX+cardW/2,avatarY=cardY+35;
          ctx.save();ctx.shadowColor='rgba(15,35,63,.24)';ctx.shadowBlur=16;ctx.shadowOffsetY=6;ctx.fillStyle='#fff';roundRect(cardX,cardY,cardW,cardH,15);ctx.fill();ctx.restore();
          ctx.save();ctx.beginPath();ctx.arc(avatarX,avatarY,avatar/2,0,Math.PI*2);ctx.clip();drawCover(images[employee.id],avatarX-avatar/2,avatarY-avatar/2,avatar,avatar);ctx.restore();
          ctx.strokeStyle=leader?'#f4b740':'#dce5ef';ctx.lineWidth=leader?4:2;ctx.beginPath();ctx.arc(avatarX,avatarY,avatar/2+2,0,Math.PI*2);ctx.stroke();
          if(leader){ctx.fillStyle='#f4b740';ctx.beginPath();ctx.arc(cardX+cardW-18,cardY+18,12,0,Math.PI*2);ctx.fill();ctx.fillStyle='#fff';ctx.font='700 13px Arial';ctx.textAlign='center';ctx.fillText('★',cardX+cardW-18,cardY+23);}
          ctx.fillStyle='#13233a';ctx.font='800 11px "Noto Sans Thai",Tahoma,sans-serif';ctx.textAlign='center';ctx.fillText(fitText(displayName(employee),cardW-14,'800 11px "Noto Sans Thai",Tahoma,sans-serif',8),avatarX,cardY+77);
          const role=plan.overrides?.[employee.id]?.position||employee.position||'-';ctx.fillStyle='#66758b';ctx.font='500 9.5px "Noto Sans Thai",Tahoma,sans-serif';ctx.fillText(fitText(role,cardW-15,'500 9.5px "Noto Sans Thai",Tahoma,sans-serif',7.5),avatarX,cardY+96);
          ctx.fillStyle='#eef2ff';roundRect(cardX+cardW/2-31,cardY+106,62,16,8);ctx.fill();ctx.fillStyle='#4f46e5';ctx.font='700 8.5px "Noto Sans Thai",Tahoma,sans-serif';ctx.fillText(employee.employeeCode||group.level,avatarX,cardY+118);
          ctx.textAlign='left';cardX+=cardW+cardGap;
        });
        cardY+=cardH+rowGap;
      }
      y+=group.height+bandGap;
    });

    ctx.fillStyle='#dde5ef';ctx.fillRect(pad,canvasH-footerH+10,canvasW-pad*2,1);ctx.fillStyle='#65758a';ctx.font='500 12px "Noto Sans Thai",Tahoma,sans-serif';ctx.textAlign='left';
    ctx.fillText('ภาพนี้สร้างจากข้อมูลสมาชิกของทีมที่เลือกใน Team Planner',pad,canvasH-25);ctx.textAlign='right';ctx.fillText('Org Chart Planner',canvasW-pad,canvasH-25);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png',1));if(!blob)throw new Error('PNG_CREATE_FAILED');
    const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=`ทีม-${(plan.name||'ทีมจำลอง').replace(/[\\/:*?"<>|]/g,'')}-pyramid.png`;
    document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),4000);showToast(`ส่งออกพีระมิดทีม “${plan.name}” แล้ว`);
  }catch(error){console.error(error);showToast('สร้างรูปพีระมิดไม่สำเร็จ กรุณาลองอีกครั้ง');}
  finally{if(btn){btn.disabled=false;btn.textContent=oldLabel;}}
}
function renderTeamPlanList(){
  const el=$('teamPlanList');if(!el)return;
  el.innerHTML=teamPlans.map(p=>`<button class="team-plan-item ${p.id===activeTeamId?'active':''}" data-team-plan="${escapeHtml(p.id)}"><strong>${escapeHtml(p.name)}</strong><span>${p.memberIds.length} คน • ${escapeHtml(teamStatusLabel(p.status))}${p.department?' • '+escapeHtml(p.department):''}</span></button>`).join('')||'<div class="empty-state" style="padding:12px 5px">ยังไม่มีทีมจำลอง</div>';
  el.querySelectorAll('[data-team-plan]').forEach(btn=>btn.onclick=()=>{activeTeamId=btn.dataset.teamPlan;selectedTeamMemberId=null;renderTeamView();});
}
function renderTeamView(){
  const plan=currentTeam();renderTeamPlanList();
  $('teamNoPlan').hidden=!!plan;$('teamPlanForm').hidden=!plan;
  $('teamCanvasTitle').textContent=plan?.name||'ยังไม่ได้เลือกทีม';$('teamCanvasSub').textContent=plan?`${teamStatusLabel(plan.status)} • ${plan.memberIds.length} คน • พื้นที่จำลองแยกจาก Org Chart จริง`:'กด “เพิ่มทีม” เพื่อสร้างพื้นที่จำลองใหม่';
  $('teamLayoutModeSelect').disabled=!plan;$('teamAutoLayoutBtn').disabled=!plan;$('saveTeamBtn').disabled=!plan;$('exportTeamImageBtn').disabled=!plan;$('teamFitBtn').disabled=!plan;$('teamZoomInBtn').disabled=!plan;$('teamZoomOutBtn').disabled=!plan;
  if(plan){$('teamNameInput').value=plan.name||'';$('teamObjectiveInput').value=plan.objective||'';$('teamDepartmentInput').value=plan.department||'';$('teamStatusInput').value=plan.status||'draft';$('teamLayoutModeSelect').value=plan.layoutMode||'tree';}
  renderTeamEmployeeList();renderTeamCanvas();renderTeamMemberInspector();teamApplyTransform();
}
function renderTeamEmployeeList(){
  const plan=currentTeam(),q=teamSearchQuery.trim().toLowerCase();
  const filtered=employees.filter(e=>(!teamLevelQuery||e.level===teamLevelQuery)&&(!q||[e.name,e.nickname,e.employeeCode,e.position,e.section,e.department,e.deptCost].join(' ').toLowerCase().includes(q))).sort((a,b)=>levelRank(a.level)-levelRank(b.level)||displayName(a).localeCompare(displayName(b),'th'));
  const TEAM_LIST_CAP=80;
  const list=filtered.slice(0,TEAM_LIST_CAP);
  $('teamEmployeeList').innerHTML=list.map(e=>{const used=teamHasMember(e.id,plan);return `<div class="team-employee-item" draggable="${plan&&!used?'true':'false'}" data-team-emp="${e.id}"><img src="${e.image||DEFAULT_AVATAR}" loading="lazy" decoding="async"><div class="txt"><strong>${escapeHtml(displayName(e))}</strong><span>${escapeHtml(e.level||'')} • ${escapeHtml(e.employeeCode||'')} • ${escapeHtml(e.position||'')}</span></div><button class="${used?'used':''}" data-team-add="${e.id}" ${!plan?'disabled':''}>${used?'ดู':'เพิ่ม'}</button></div>`}).join('')||'<div class="empty-state">ไม่พบพนักงาน</div>';
  if(filtered.length>TEAM_LIST_CAP){$('teamEmployeeList').innerHTML+=`<div class="empty-state" style="padding:8px 5px">พบ ${filtered.length} คน แสดง ${TEAM_LIST_CAP} คนแรก — พิมพ์ค้นหาเพื่อดูคนอื่น</div>`;}
  document.querySelectorAll('[data-team-add]').forEach(btn=>btn.onclick=ev=>{ev.stopPropagation();const id=Number(btn.dataset.teamAdd);if(teamHasMember(id)){selectedTeamMemberId=id;renderTeamView();teamFocusCard(id);}else addEmployeeToTeam(id,null,teamPickLeader());});
  document.querySelectorAll('[data-team-emp][draggable="true"]').forEach(el=>el.addEventListener('dragstart',ev=>{
    ev.dataTransfer.setData('text/team-employee',el.dataset.teamEmp);
    ev.dataTransfer.setData('text/plain',el.dataset.teamEmp);
    ev.dataTransfer.effectAllowed='copy';
  }));
}
function ensureTeamBoardSize(plan=currentTeam()){
  if(!plan)return;const vals=Object.values(plan.positions||{});const maxX=Math.max(...vals.map(p=>Number(p.x||0)+CARD_W),1800),maxY=Math.max(...vals.map(p=>Number(p.y||0)+CARD_H),1100);$('teamBoard').style.width=(maxX+400)+'px';$('teamBoard').style.height=(maxY+400)+'px';
}
function renderTeamCanvas(){
  const plan=currentTeam(),layer=$('teamCards');$('teamLinks').innerHTML='';$('teamLevelLabels').innerHTML='';layer.innerHTML='';
  if(!plan){layer.innerHTML='<div class="team-empty"><b>ยังไม่มีทีมจำลอง</b><br><br>กดปุ่ม “เพิ่มทีม” ทางซ้าย แล้วตั้งชื่อ เช่น ทีม B2C หรือทีม B2B</div>';return;}
  if(!plan.memberIds.length){layer.innerHTML='<div class="team-empty"><b>ทีมนี้ยังไม่มีสมาชิก</b><br><br>กด “เพิ่ม” ที่รายชื่อด้านซ้าย หรือลากพนักงานมาวางในพื้นที่นี้</div>';ensureTeamBoardSize(plan);return;}
  teamMembers(plan).forEach(e=>{
    const c=document.createElement('article');c.className='team-card';c.dataset.teamCard=e.id;
    const lv=teamLevelLabel(e,plan),pos=teamPositionLabel(e,plan),childCount=teamChildrenOf(e.id,plan).length,isRoot=!teamSupervisorOf(e.id,plan);
    c.innerHTML=`<div class="card-level" style="background:${teamLevelColor(lv)}"></div><div class="drag-hint">⠿</div><div class="card-body"><img src="${e.image||DEFAULT_AVATAR}" alt="" loading="lazy" decoding="async"><div class="card-main"><div class="card-name">${escapeHtml(displayName(e))}</div><div class="card-position">${escapeHtml(pos)}</div><div class="card-meta"><span class="badge">${escapeHtml(lv)}</span><span class="badge">${escapeHtml(e.employeeCode||'-')}</span>${e.deptCost?`<span class="badge dept-cost">${escapeHtml(e.deptCost)}</span>`:''}${isRoot?'<span class="badge head-badge">ไม่มีหัวหน้า</span>':''}</div></div></div><div class="card-foot"><span>${escapeHtml(e.section||e.department||'-')}</span><span>${childCount} ลูกทีม</span></div>`;
    c.title='ลากเพื่อย้ายตำแหน่ง • วางบนคนอื่นเพื่อเปลี่ยนหัวหน้าในทีมจำลอง • Shift+ลากเพื่อย้ายเฉพาะคนเดียว';
    c.addEventListener('pointerdown',teamStartCardDrag);c.addEventListener('click',ev=>{ev.stopPropagation();if(teamDragState&&teamDragState.moved)return;selectTeamMember(e.id);});
    c.addEventListener('dragover',ev=>{const types=Array.from(ev.dataTransfer?.types||[]);if(types.includes('text/team-employee')||types.includes('text/plain')){ev.preventDefault();c.classList.add('drop-target')}});
    c.addEventListener('dragleave',()=>c.classList.remove('drop-target'));
    c.addEventListener('drop',ev=>{const raw=ev.dataTransfer.getData('text/team-employee')||ev.dataTransfer.getData('text/plain');if(!raw)return;ev.preventDefault();ev.stopPropagation();c.classList.remove('drop-target');addEmployeeToTeam(Number(raw),null,e.id)});
    layer.appendChild(c);
  });
  teamRenderPositions();teamDrawLinks();ensureTeamBoardSize(plan);teamRefreshLevelBands(plan);
}
function teamRenderPositions(){
  const plan=currentTeam();if(!plan)return;document.querySelectorAll('.team-card').forEach(c=>{const id=Number(c.dataset.teamCard),p=plan.positions[id]||{x:140,y:120};c.style.left=p.x+'px';c.style.top=p.y+'px';c.classList.toggle('selected',id===Number(selectedTeamMemberId));});
  if(plan.layoutMode==='rows')teamRefreshLevelBands(plan);
}
function teamDrawLinks(){
  const plan=currentTeam();if(!plan)return;const paths=[];
  teamMembers(plan).forEach(e=>{const sup=teamSupervisorOf(e.id,plan),a=plan.positions[sup],b=plan.positions[e.id];if(!sup||!a||!b)return;const x1=a.x+CARD_W/2,y1=a.y+CARD_H,x2=b.x+CARD_W/2,y2=b.y,mid=y1+(y2-y1)*.5;const selected=(Number(selectedTeamMemberId)===e.id||Number(selectedTeamMemberId)===sup)?'selected':'';paths.push(`<path class="${selected}" d="M ${x1} ${y1} V ${mid} H ${x2} V ${y2}"/>`)});$('teamLinks').innerHTML=paths.join('');
}
function teamRenderLevelLabels(rows,maxX){
  $('teamLevelLabels').innerHTML=rows.map(r=>`<div class="team-level-row-band" style="top:${r.top-16}px;width:${maxX+60}px;height:${CARD_H+32}px;background:${r.soft}"></div><div class="team-level-row-label" style="top:${r.y}px"><b style="background:${r.color}">${escapeHtml(r.label)}</b><i>${r.count} คน</i></div>`).join('');
}
function teamRefreshLevelBands(plan=currentTeam()){
  if(!plan||plan.layoutMode!=='rows'||!plan.memberIds.length){$('teamLevelLabels').innerHTML='';return;}
  const levels=['M3','M2','M1','M0','O3','O2','O1','S'],colors={M3:'#7f1d1d',M2:'#b45309',M1:'#a16207',M0:'#ca8a04',O3:'#1d4ed8',O2:'#0f766e',O1:'#475569',S:'#6b21a8',_other:'#334155'},soft={M3:'#f6cdd0',M2:'#fbdcb8',M1:'#faedad',M0:'#fef3c7',O3:'#c3ddf9',O2:'#b9ecdf',O1:'#d7dee6',S:'#e3cdf3',_other:'#dde2e8'};
  const grouped={};[...levels,'_other'].forEach(k=>grouped[k]=[]);
  teamMembers(plan).forEach(e=>{const key=levels.includes(teamLevelLabel(e,plan))?teamLevelLabel(e,plan):'_other',pos=plan.positions[e.id];if(pos)grouped[key].push(pos)});
  const info=[];[...levels,'_other'].forEach(key=>{const vals=grouped[key];if(!vals.length)return;const top=Math.min(...vals.map(v=>Number(v.y)||0));info.push({label:key==='_other'?'อื่นๆ':key,y:top+CARD_H/2,top,count:vals.length,color:colors[key],soft:soft[key]})});
  const maxX=Math.max(...Object.values(plan.positions||{}).map(v=>Number(v.x||0)+CARD_W),1800);teamRenderLevelLabels(info,maxX);
}
function teamAutoLayout(notify=true){const p=currentTeam();if(!p)return;if((p.layoutMode||'tree')==='rows')teamAutoLayoutRows(notify);else teamAutoLayoutTree(notify)}
function teamAutoLayoutRows(notify=true){
  const p=currentTeam(),levels=['M3','M2','M1','M0','O3','O2','O1','S'],rows={};levels.forEach(l=>rows[l]=[]);rows._other=[];
  const {map,roots}=teamBuildTree(p),order=[],seen=new Set();function dfs(id){if(seen.has(id))return;seen.add(id);order.push(id);(map.get(id)||[]).forEach(dfs)}roots.forEach(dfs);p.memberIds.forEach(id=>{if(!seen.has(id))dfs(id)});
  order.forEach(id=>{const e=byId(id),key=levels.includes(teamLevelLabel(e,p))?teamLevelLabel(e,p):'_other';rows[key].push(id)});
  const colors={M3:'#7f1d1d',M2:'#b45309',M1:'#a16207',M0:'#ca8a04',O3:'#1d4ed8',O2:'#0f766e',O1:'#475569',S:'#6b21a8',_other:'#334155'},soft={M3:'#f6cdd0',M2:'#fbdcb8',M1:'#faedad',M0:'#fef3c7',O3:'#c3ddf9',O2:'#b9ecdf',O1:'#d7dee6',S:'#e3cdf3',_other:'#dde2e8'};
  p.positions={};let y=120;const info=[];[...levels,'_other'].forEach(key=>{const ids=rows[key];if(!ids.length)return;let x=140;ids.forEach(id=>{p.positions[id]={x,y};x+=CARD_W+GAP_X});info.push({label:key==='_other'?'อื่นๆ':key,y:y+CARD_H/2,top:y,count:ids.length,color:colors[key],soft:soft[key]});y+=CARD_H+GAP_Y});
  const maxX=Math.max(...Object.values(p.positions).map(v=>v.x+CARD_W),1800);teamRenderLevelLabels(info,maxX);ensureTeamBoardSize(p);teamRenderPositions();teamDrawLinks();if(notify){p.view.zoom=.58;p.view.panX=35;p.view.panY=25;persistTeamChange('จัดเรียงทีมตามระดับแล้ว')}
}
function teamAutoLayoutTree(notify=true){
  const p=currentTeam(),{map,roots}=teamBuildTree(p),seen=new Set();function subtree(id,depth=0){if(seen.has(id))return {w:CARD_W,h:CARD_H,nodes:[{id,x:0,y:0}]};seen.add(id);const kids=(map.get(id)||[]).filter(k=>k!==id).map(k=>subtree(k,depth+1));if(!kids.length)return {w:CARD_W,h:CARD_H,nodes:[{id,x:0,y:0}]};const maxCols=depth===0?6:(depth===1?5:6),rows=[];for(let i=0;i<kids.length;i+=maxCols)rows.push(kids.slice(i,i+maxCols));const metrics=rows.map(r=>({w:r.reduce((s,b)=>s+b.w,0)+GAP_X*(r.length-1),h:Math.max(...r.map(b=>b.h))})),contentW=Math.max(CARD_W,...metrics.map(m=>m.w));let y=CARD_H+GAP_Y;const nodes=[];rows.forEach((r,ri)=>{let x=(contentW-metrics[ri].w)/2;r.forEach(b=>{b.nodes.forEach(n=>nodes.push({...n,x:n.x+x,y:n.y+y}));x+=b.w+GAP_X});y+=metrics[ri].h+GAP_Y});nodes.push({id,x:(contentW-CARD_W)/2,y:0});return {w:contentW,h:y-GAP_Y,nodes}}
  const blocks=roots.map(r=>subtree(r,0));p.memberIds.filter(id=>!seen.has(id)).forEach(id=>blocks.push(subtree(id,0)));let x=140;p.positions={};blocks.forEach(b=>{b.nodes.forEach(n=>p.positions[n.id]={x:n.x+x,y:n.y+120});x+=b.w+180});$('teamLevelLabels').innerHTML='';ensureTeamBoardSize(p);teamRenderPositions();teamDrawLinks();if(notify){p.view.zoom=.58;p.view.panX=35;p.view.panY=25;persistTeamChange('จัดเรียงทีมตามสายบังคับบัญชาแล้ว')}
}
function teamApplyTransform(){const p=currentTeam();if(!p)return;$('teamBoard').style.transform=`translate(${p.view.panX}px,${p.view.panY}px) scale(${p.view.zoom})`;$('teamZoomLabel').textContent=Math.round(p.view.zoom*100)+'%'}
function teamSetZoom(z,center=true){const p=currentTeam();if(!p)return;const old=p.view.zoom;p.view.zoom=Math.max(.18,Math.min(1.5,z));if(center){const r=$('teamBoardWrap').getBoundingClientRect(),cx=r.width/2,cy=r.height/2;p.view.panX=cx-(cx-p.view.panX)*(p.view.zoom/old);p.view.panY=cy-(cy-p.view.panY)*(p.view.zoom/old)}teamApplyTransform();scheduleLocalViewSave()}
function teamFitToScreen(){const p=currentTeam();if(!p||!p.memberIds.length)return;const vals=Object.values(p.positions);if(!vals.length)return;const minX=Math.min(...vals.map(v=>v.x)),minY=Math.min(...vals.map(v=>v.y)),maxX=Math.max(...vals.map(v=>v.x+CARD_W)),maxY=Math.max(...vals.map(v=>v.y+CARD_H)),r=$('teamBoardWrap').getBoundingClientRect();p.view.zoom=Math.max(.18,Math.min(.85,Math.min((r.width-70)/(maxX-minX),(r.height-70)/(maxY-minY))));p.view.panX=(r.width-(maxX-minX)*p.view.zoom)/2-minX*p.view.zoom;p.view.panY=(r.height-(maxY-minY)*p.view.zoom)/2-minY*p.view.zoom;teamApplyTransform();scheduleLocalViewSave()}
function teamFocusCard(id){const p=currentTeam(),pos=p?.positions?.[id];if(!p||!pos)return;const r=$('teamBoardWrap').getBoundingClientRect();p.view.panX=r.width/2-(pos.x+CARD_W/2)*p.view.zoom;p.view.panY=r.height/2-(pos.y+CARD_H/2)*p.view.zoom;teamApplyTransform()}
function selectTeamMember(id){selectedTeamMemberId=Number(id);teamRenderPositions();renderTeamEmployeeList();renderTeamMemberInspector();teamDrawLinks()}
function renderTeamMemberInspector(){
  const p=currentTeam(),e=p&&teamHasMember(selectedTeamMemberId,p)?byId(selectedTeamMemberId):null;$('teamMemberEmpty').hidden=!!e;$('teamMemberForm').hidden=!e;if(!e)return;
  $('teamSelImage').src=e.image||DEFAULT_AVATAR;$('teamSelDisplay').textContent=displayName(e);$('teamSelCode').textContent=`รหัส ${e.employeeCode||'-'} • ระดับจริง ${e.level||'-'}${e.deptCost?' • Dept-Cost '+e.deptCost:''}`;$('teamEditPosition').value=p.overrides[e.id]?.position||e.position||'';$('teamEditLevel').value=p.overrides[e.id]?.level||e.level||'O1';$('teamEditNote').value=p.overrides[e.id]?.note||'';
  const blocked=teamDescendantsOf(e.id,p),current=teamSupervisorOf(e.id,p);$('teamEditSupervisor').innerHTML='<option value="">— ไม่มีหัวหน้า / ระดับบนสุด —</option>'+teamMembers(p).filter(x=>x.id!==e.id&&!blocked.has(x.id)).sort((a,b)=>levelRank(teamLevelLabel(a,p))-levelRank(teamLevelLabel(b,p))||displayName(a).localeCompare(displayName(b),'th')).map(x=>`<option value="${x.id}" ${x.id===current?'selected':''}>${escapeHtml(displayName(x))} • ${escapeHtml(teamLevelLabel(x,p))}</option>`).join('');
}
function persistTeamChange(message='อัปเดตทีมจำลองแล้ว'){const p=currentTeam();if(p)p.updatedAt=new Date().toISOString();saveState(false);renderTeamView();if(message)showToast(message)}
function createNewTeam(){let n=prompt('ตั้งชื่อทีมจำลอง เช่น ทีม B2C หรือทีม B2B','ทีมใหม่');if(n===null)return;n=n.trim()||`ทีมใหม่ ${teamPlans.length+1}`;const p=createTeamPlan(n);teamPlans.push(p);activeTeamId=p.id;selectedTeamMemberId=null;persistTeamChange(`สร้าง ${n} แล้ว`)}
function commitSelectedTeamMemberForm(){
  const p=currentTeam(),e=byId(selectedTeamMemberId);if(!p||!e||$('teamMemberForm').hidden)return true;
  const sup=$('teamEditSupervisor').value?Number($('teamEditSupervisor').value):null;
  if(sup===e.id||teamDescendantsOf(e.id,p).has(sup)){showToast('เลือกหัวหน้านี้ไม่ได้ เพราะโครงสร้างจะวนซ้ำ');return false;}
  p.supervisors[e.id]=sup;
  p.overrides[e.id]={position:$('teamEditPosition').value.trim()||e.position||'',level:$('teamEditLevel').value,note:$('teamEditNote').value.trim()};
  ensureSingleTeamLeader(p,false);return true;
}
function applyTeamSettings(){const p=currentTeam();if(!p||!commitSelectedTeamMemberForm())return;p.name=$('teamNameInput').value.trim()||'ทีมจำลอง';p.objective=$('teamObjectiveInput').value.trim();p.department=$('teamDepartmentInput').value.trim();p.status=$('teamStatusInput').value;persistTeamChange('บันทึกข้อมูลทีมและสมาชิกแล้ว')}
function deleteTeamPlan(){const p=currentTeam();if(!p||!confirm(`ลบทีมจำลอง “${p.name}” หรือไม่?`))return;teamPlans=teamPlans.filter(x=>x.id!==p.id);activeTeamId=teamPlans[0]?.id||null;selectedTeamMemberId=null;persistTeamChange('ลบทีมจำลองแล้ว')}
function teamPickLeader(plan=currentTeam()){
  if(!plan||!plan.memberIds.length)return null;
  // leaderId ใช้เป็นตัวแทนสำหรับการเรียง/ส่งออกเท่านั้น ห้ามนำไปบังคับ supervisor ของสมาชิก
  const roots=teamMembers(plan).filter(e=>!teamSupervisorOf(e.id,plan));
  const pool=roots.length?roots:teamMembers(plan);
  pool.sort((a,b)=>{
    const levelDiff=levelRank(teamLevelLabel(a,plan))-levelRank(teamLevelLabel(b,plan));
    if(levelDiff)return levelDiff;
    const pa=plan.positions?.[a.id]||{},pb=plan.positions?.[b.id]||{};
    const yDiff=Number(pa.y||0)-Number(pb.y||0);
    if(yDiff)return yDiff;
    const xDiff=Number(pa.x||0)-Number(pb.x||0);
    if(xDiff)return xDiff;
    return displayName(a).localeCompare(displayName(b),'th');
  });
  const leader=pool[0]?.id||null;
  plan.leaderId=leader;
  return leader;
}
function ensureSingleTeamLeader(plan=currentTeam(),connectOrphans=false){
  if(!plan||!plan.memberIds.length){if(plan)plan.leaderId=null;return null}
  // รองรับหลายคนที่ไม่มีหัวหน้า: ล้างเฉพาะ supervisor ที่ไม่ถูกต้อง แต่ไม่เชื่อม orphan กลับเข้าหาหัวหน้าคนแรก
  plan.memberIds.forEach(id=>{id=Number(id);const sup=teamSupervisorOf(id,plan);if(sup&&(!teamHasMember(sup,plan)||sup===id))plan.supervisors[id]=null;});
  return teamPickLeader(plan);
}
function teamDefaultSupervisorId(plan=currentTeam()){
  if(!plan)return null;
  return teamPickLeader(plan);
}
function addEmployeeToTeam(empId,dropPos=null,supervisorId=undefined){
  const p=currentTeam(),e=byId(empId);if(!p){showToast('กรุณาสร้างทีมก่อน');return}if(!e)return;if(teamHasMember(empId,p)){selectedTeamMemberId=empId;renderTeamView();return}
  const hadMembers=p.memberIds.length>0;
  const currentLeader=teamPickLeader(p);
  const supervisorWasSpecified=supervisorId!==undefined;
  const resolvedSupervisor=hadMembers
    ?(supervisorWasSpecified?(supervisorId&&teamHasMember(supervisorId,p)?Number(supervisorId):null):currentLeader)
    :null;
  p.memberIds.push(empId);
  if(!hadMembers)p.leaderId=Number(empId);
  p.supervisors[empId]=resolvedSupervisor&&resolvedSupervisor!==Number(empId)?resolvedSupervisor:null;
  p.overrides[empId]={position:e.position||'',level:e.level||'O1',note:''};
  if(!hadMembers&&dropPos){
    p.positions[empId]={x:Math.max(0,dropPos.x),y:Math.max(0,dropPos.y)};
  }else{
    const vals=Object.values(p.positions),maxX=vals.length?Math.max(...vals.map(v=>Number(v.x||0)+CARD_W)):140;
    p.positions[empId]={x:maxX+GAP_X,y:120};
  }
  ensureSingleTeamLeader(p,false);
  selectedTeamMemberId=empId;
  if(p.memberIds.length>1)teamAutoLayout(false);
  const boss=p.supervisors[empId]?byId(p.supervisors[empId]):null;
  persistTeamChange(boss?`เพิ่ม ${displayName(e)} เป็นลูกทีมของ ${displayName(boss)} แล้ว`:`เพิ่ม ${displayName(e)} เป็นหัวหน้าทีมแล้ว`)
}
function removeSelectedTeamMember(){const p=currentTeam(),e=byId(selectedTeamMemberId);if(!p||!e||!confirm(`นำ ${displayName(e)} ออกจากทีม “${p.name}” หรือไม่?`))return;teamChildrenOf(e.id,p).forEach(c=>p.supervisors[c.id]=null);p.memberIds=p.memberIds.filter(id=>id!==e.id);delete p.supervisors[e.id];delete p.positions[e.id];delete p.overrides[e.id];ensureSingleTeamLeader(p,false);selectedTeamMemberId=null;persistTeamChange('นำพนักงานออกจากทีมจำลองแล้ว')}
function applyTeamMemberEdit(){const p=currentTeam(),e=byId(selectedTeamMemberId);if(!p||!e||!commitSelectedTeamMemberForm())return;persistTeamChange(teamSupervisorOf(e.id,p)?'บันทึกหัวหน้าและข้อมูลสมาชิกแล้ว':'บันทึกเป็นระดับบนสุดโดยไม่มีหัวหน้าแล้ว')}
function teamGetDropTargetAt(x,y){
  if(!teamDragState)return null;
  const direct=document.elementsFromPoint(x,y).map(el=>el.closest?.('.team-card')).find(Boolean);
  if(direct){
    const id=Number(direct.dataset.teamCard);
    if(id&&!teamDragState.branchIds.has(id))return id;
  }
  let nearest=null,nearestDistance=Infinity;
  document.querySelectorAll('.team-card').forEach(card=>{
    const id=Number(card.dataset.teamCard);
    if(!id||teamDragState.branchIds.has(id))return;
    const r=card.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2;
    const distance=Math.hypot(x-cx,y-cy);
    if(distance<nearestDistance){nearestDistance=distance;nearest=id}
  });
  return nearestDistance<=125?nearest:null;
}
function teamClearDropTarget(){document.querySelectorAll('.team-card.drop-target').forEach(c=>c.classList.remove('drop-target'))}
function teamStartCardDrag(ev){if(ev.button!==0)return;ev.preventDefault();ev.stopPropagation();const p=currentTeam(),id=Number(ev.currentTarget.dataset.teamCard);selectTeamMember(id);const branchIds=ev.shiftKey?new Set([id]):new Set([id,...teamDescendantsOf(id,p)]),originals={};branchIds.forEach(x=>{const pos=p.positions[x]||{x:0,y:0};originals[x]={x:pos.x,y:pos.y}});teamDragState={id,pointerId:ev.pointerId,startX:ev.clientX,startY:ev.clientY,moved:false,branchIds,originals,dropTargetId:null};ev.currentTarget.classList.add('dragging');document.querySelectorAll('.team-card').forEach(c=>{if(branchIds.has(Number(c.dataset.teamCard)))c.classList.add('drag-branch')});try{ev.currentTarget.setPointerCapture(ev.pointerId)}catch(e){}window.addEventListener('pointermove',teamMoveCard,{passive:false});window.addEventListener('pointerup',teamEndCardDrag,{once:true});window.addEventListener('pointercancel',teamCancelCardDrag,{once:true})}
function teamMoveCard(ev){const p=currentTeam();if(!teamDragState||!p||ev.pointerId!==teamDragState.pointerId)return;ev.preventDefault();const dx=(ev.clientX-teamDragState.startX)/p.view.zoom,dy=(ev.clientY-teamDragState.startY)/p.view.zoom;if(Math.abs(dx)+Math.abs(dy)>4)teamDragState.moved=true;if(!teamDragState.moved)return;teamDragState.branchIds.forEach(id=>{const o=teamDragState.originals[id];p.positions[id]={x:Math.max(0,o.x+dx),y:Math.max(0,o.y+dy)}});teamRenderPositions();teamClearDropTarget();const target=teamGetDropTargetAt(ev.clientX,ev.clientY);teamDragState.dropTargetId=target;if(target)document.querySelector(`.team-card[data-team-card="${target}"]`)?.classList.add('drop-target');teamDrawLinks()}
function teamCleanupDrag(){teamClearDropTarget();document.querySelectorAll('.team-card.dragging,.team-card.drag-branch').forEach(c=>c.classList.remove('dragging','drag-branch'));window.removeEventListener('pointermove',teamMoveCard)}
function teamEndCardDrag(ev){
  const p=currentTeam();if(!teamDragState||!p||ev.pointerId!==teamDragState.pointerId)return;
  const s=teamDragState;teamDragState=null;teamCleanupDrag();if(!s.moved)return;
  if(s.dropTargetId){
    p.supervisors[s.id]=s.dropTargetId;
    if(Number(p.leaderId)===Number(s.id))p.leaderId=teamPickLeader(p);
    ensureSingleTeamLeader(p,false);
    teamAutoLayout(false);
    const member=byId(s.id),boss=byId(s.dropTargetId);
    persistTeamChange(`เชื่อม ${member?displayName(member):'สมาชิก'} เป็นลูกทีมของ ${boss?displayName(boss):'หัวหน้า'} แล้ว`);
  }else{
    // วางบนพื้นที่ว่าง = ย้ายตำแหน่งเท่านั้น ห้ามเติมหัวหน้ากลับอัตโนมัติ
    ensureSingleTeamLeader(p,false);saveState(false);teamDrawLinks();showToast(s.branchIds.size>1?`ย้ายทั้งสาย ${s.branchIds.size} คนแล้ว`:'ย้ายตำแหน่งในทีมแล้ว');
  }
}
function teamCancelCardDrag(){const p=currentTeam();if(!teamDragState||!p)return;const s=teamDragState;teamDragState=null;Object.entries(s.originals).forEach(([id,pos])=>p.positions[id]={x:pos.x,y:pos.y});teamCleanupDrag();teamRenderPositions();teamDrawLinks()}
async function saveTeamPlanCloud(){saveState(false);await cloudSave(true);showToast('บันทึกทีมจำลองลง Firebase แล้ว')}
const teamWrap=$('teamBoardWrap');
teamWrap.addEventListener('pointerdown',ev=>{if(ev.target.closest('.team-card'))return;const p=currentTeam();if(!p)return;teamPanState={x:ev.clientX,y:ev.clientY,px:p.view.panX,py:p.view.panY};try{teamWrap.setPointerCapture(ev.pointerId)}catch(e){}teamWrap.classList.add('panning')});
teamWrap.addEventListener('pointermove',ev=>{const p=currentTeam();if(!teamPanState||!p)return;p.view.panX=teamPanState.px+(ev.clientX-teamPanState.x);p.view.panY=teamPanState.py+(ev.clientY-teamPanState.y);requestTeamTransform()});
teamWrap.addEventListener('pointerup',()=>{if(teamPanState)scheduleLocalViewSave();teamPanState=null;teamWrap.classList.remove('panning')});
teamWrap.addEventListener('pointercancel',()=>{teamPanState=null;teamWrap.classList.remove('panning')});
teamWrap.addEventListener('wheel',ev=>{const p=currentTeam();if(!p)return;ev.preventDefault();const old=p.view.zoom,f=ev.deltaY<0?1.1:.9,r=teamWrap.getBoundingClientRect(),mx=ev.clientX-r.left,my=ev.clientY-r.top;p.view.zoom=Math.max(.18,Math.min(1.5,p.view.zoom*f));p.view.panX=mx-(mx-p.view.panX)*(p.view.zoom/old);p.view.panY=my-(my-p.view.panY)*(p.view.zoom/old);markZooming(teamWrap);requestTeamTransform();scheduleLocalViewSave()},{passive:false});
teamWrap.addEventListener('dragover',ev=>{const types=Array.from(ev.dataTransfer?.types||[]);if(types.includes('text/team-employee')||types.includes('text/plain')){ev.preventDefault();teamWrap.classList.add('dragover')}});
teamWrap.addEventListener('dragleave',()=>teamWrap.classList.remove('dragover'));
teamWrap.addEventListener('drop',ev=>{
  const raw=ev.dataTransfer.getData('text/team-employee')||ev.dataTransfer.getData('text/plain');
  teamWrap.classList.remove('dragover');if(!raw)return;ev.preventDefault();
  const p=currentTeam(),r=teamWrap.getBoundingClientRect();if(!p)return;
  const card=document.elementsFromPoint(ev.clientX,ev.clientY).map(el=>el.closest?.('.team-card')).find(Boolean);
  const supervisorId=card?Number(card.dataset.teamCard):null;
  const dropPos={x:(ev.clientX-r.left-p.view.panX)/p.view.zoom-CARD_W/2,y:(ev.clientY-r.top-p.view.panY)/p.view.zoom-CARD_H/2};
  addEmployeeToTeam(Number(raw),supervisorId?null:dropPos,supervisorId);
});
$('newTeamBtn').onclick=createNewTeam;$('saveTeamBtn').onclick=saveTeamPlanCloud;$('exportTeamImageBtn').onclick=exportTeamAsImage;$('applyTeamSettingsBtn').onclick=applyTeamSettings;$('deleteTeamBtn').onclick=deleteTeamPlan;$('applyTeamMemberBtn').onclick=applyTeamMemberEdit;$('removeTeamMemberBtn').onclick=removeSelectedTeamMember;$('focusTeamMemberBtn').onclick=()=>teamFocusCard(selectedTeamMemberId);$('teamEmployeeSearch').oninput=e=>{teamSearchQuery=e.target.value;renderTeamEmployeeList()};$('teamEmployeeLevel').onchange=e=>{teamLevelQuery=e.target.value;renderTeamEmployeeList()};$('teamAutoLayoutBtn').onclick=()=>teamAutoLayout(true);$('teamLayoutModeSelect').onchange=e=>{const p=currentTeam();if(!p)return;p.layoutMode=e.target.value;teamAutoLayout(true)};$('teamZoomInBtn').onclick=()=>{const p=currentTeam();if(p)teamSetZoom(p.view.zoom*1.15)};$('teamZoomOutBtn').onclick=()=>{const p=currentTeam();if(p)teamSetZoom(p.view.zoom/1.15)};$('teamFitBtn').onclick=teamFitToScreen;
/* =============== END TEAM ORG CHART SIMULATOR =============== */

/* =============== END FLOOR MAP =============== */

function switchOrgLayoutView(){
  layoutMode=$('layoutModeSelect').value==='rows'?'rows':'tree';
  autoLayout(false);fitToScreen();scheduleLocalViewSave();
  showToast(layoutMode==='tree'?'เปลี่ยนเป็นแผนภูมิต้นไม้แล้ว':'เปลี่ยนเป็นขั้นบันไดตามระดับแล้ว');
}
$('autoLayoutBtn').onclick=()=>autoLayout(true);$('saveBtn').onclick=async()=>{saveState(false);await cloudSave(true);};$('excelBtn').onclick=exportExcel;$('cloudStatus').onclick=openCloudModal;$('cloudStatus').style.cursor='pointer';$('cloudStatus').title='ดูสถานะ Firebase';
$('zoomInBtn').onclick=()=>setZoom(zoom*1.15);$('zoomOutBtn').onclick=()=>setZoom(zoom/1.15);$('fitBtn').onclick=fitToScreen;$('printBtn').onclick=()=>window.print();
$('resetBtn').onclick=()=>{if(confirm('คืนข้อมูล ชื่อ ตำแหน่ง หัวหน้า และการจัดวางทั้งหมดเป็นต้นฉบับหรือไม่?\n\nสาย M1 รหัส 05676 → O1 รหัส 05586 และ 05587 จะคงไว้เหมือนเดิม (แผนผังคลังสินค้าจะถูกล้างด้วย)')){const currentOrgSnapshot=employees.map(e=>({...e}));storageRemove();employees=cloneOriginalKeepingMainBranch(currentOrgSnapshot);selectedId=null;autoLayout(false);loadFloorMapState(null);loadTeamPlanState(null);renderAll();renderFloorView();renderTeamView();zoom=.6;const top=employees.find(e=>!e.supervisorId)||employees[0];if(top)focusRootTop(top.id);showToast('คืนค่าต้นฉบับแล้ว — คงสาย M1 → O1 สองคนไว้');}};
$('applyEditBtn').onclick=applyEdit;$('focusBtn').onclick=()=>focusCard(selectedId);$('deleteEmployeeBtn').onclick=deleteSelectedEmployee;$('addEmployeeBtn').onclick=openEmployeeModal;$('closeEmployeeModalBtn').onclick=closeEmployeeModal;$('cancelAddEmployeeBtn').onclick=closeEmployeeModal;$('saveNewEmployeeBtn').onclick=addEmployee;$('newEmployeeImage').onchange=e=>e.target.files[0]&&previewNewEmployeeImage(e.target.files[0]);$('employeeModal').addEventListener('pointerdown',e=>{if(e.target===$('employeeModal'))closeEmployeeModal();});$('closeCloudModalBtn').onclick=closeCloudModal;$('cancelCloudBtn').onclick=closeCloudModal;$('saveCloudConfigBtn').onclick=saveCloudConfig;$('clearCloudConfigBtn').onclick=()=>{if(confirm('ล้างการสถานะ Firebase ของเครื่องนี้หรือไม่?')){removeCloudConfig();closeCloudModal();showToast('ล้างการตั้งค่า Cloud แล้ว');}};$('cloudModal').addEventListener('pointerdown',e=>{if(e.target===$('cloudModal'))closeCloudModal();});$('searchInput').oninput=()=>{clearSearchHighlights();applyFilter();};$('searchInput').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();executeEmployeeSearch();}};$('searchGoBtn').onclick=executeEmployeeSearch;$('sectionFilter').onchange=()=>{clearSearchHighlights();applyFilter();};$('levelFilter').onchange=()=>{clearSearchHighlights();applyFilter();};
window.addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('employeeModal').hidden)closeEmployeeModal();if(!$('cloudModal').hidden)closeCloudModal();}});
window.addEventListener('resize',()=>{if(window.innerWidth<900)setZoom(Math.min(zoom,.42),false);});

const hadSaved=!!storageGet();loadState();$('layoutModeSelect').value=layoutMode;$('layoutModeSelect').onchange=switchOrgLayoutView;if(ORG_READ_ONLY)autoLayout(false);renderAll();renderTeamView();
try{const savedCloud=JSON.parse(localStorage.getItem(CLOUD_CONFIG_KEY)||'null');if(savedCloud?.enabled===false)cloudConnected=false;}catch(e){}
updateCloudStatus();
if(!hadSaved){setTimeout(()=>{zoom=.6;const top=employees.find(e=>!e.supervisorId)||employees[0];if(top)focusRootTop(top.id);},100);}
if(cloudConnected){setTimeout(()=>cloudLoad(false),300);}
