const EXERCISES = [
  {name:"Leg Press", group:"Lower Body"},
  {name:"Leg Extension (Both)", group:"Lower Body"},
  {name:"Leg Extension (Left)", group:"Lower Body", side:"Left"},
  {name:"Leg Extension (Right)", group:"Lower Body", side:"Right"},
  {name:"Seated Leg Curl", group:"Lower Body"},
  {name:"Hip Adduction", group:"Lower Body"},
  {name:"Hip Abduction", group:"Lower Body"},
  {name:"Rotary Calf Press", group:"Lower Body"},
  {name:"Chest Press", group:"Upper Body"},
  {name:"Pec Fly", group:"Upper Body"},
  {name:"Rear Delt", group:"Upper Body"},
  {name:"Lateral Raise", group:"Upper Body"},
  {name:"Tricep Pushdown", group:"Upper Body"},
  {name:"Arm Curl", group:"Upper Body"},
  {name:"Back Extension", group:"Core / Trunk"},
  {name:"Abdominal", group:"Core / Trunk"},
  {name:"Lat Pulldown", group:"Upper Body"},
  {name:"Mid Row", group:"Upper Body"},
  {name:"Shoulder Press", group:"Upper Body"},
  {name:"Calf Raises", group:"Lower Body"},
];

const defaultState = {
  version:2,
  exerciseOrder:EXERCISES.map(e=>e.name),
  hiddenExercises:[],
  settings:Object.fromEntries(EXERCISES.map(e=>[e.name,{weight:"",seat:"",backPad:"",leg:"",start:"",other:""}])),
  weekly:{},
  workouts:[],
  activeWorkout:null,
};
let state = loadState();
let currentScreen = "dashboard";
let timerId=null, timerRemaining=20, timerPaused=false;
let timerAudioContext=null;
const $ = s=>document.querySelector(s);
const screen = $("#screen");

function loadState(){
  try{
    const saved = JSON.parse(localStorage.getItem("strengthTrackerState"));
    return normalizeState(saved);
  }catch{return structuredClone(defaultState)}
}
function normalizeState(saved){
 const base=structuredClone(defaultState);
 if(!saved||typeof saved!=="object"||Array.isArray(saved))return base;
 const names=EXERCISES.map(e=>e.name),order=Array.isArray(saved.exerciseOrder)?saved.exerciseOrder:[];
 return {...base,...saved,version:2,settings:Object.fromEntries(names.map(name=>[name,{...base.settings[name],...saved.settings?.[name]}])),exerciseOrder:[...new Set([...order.filter(n=>names.includes(n)),...names])],hiddenExercises:[...new Set((Array.isArray(saved.hiddenExercises)?saved.hiddenExercises:[]).filter(n=>names.includes(n)))]};
}
function orderedExercises(){return state.exerciseOrder.map(name=>EXERCISES.find(e=>e.name===name))}
function visibleExercises(){return orderedExercises().filter(e=>!state.hiddenExercises.includes(e.name))}
function saveState(){localStorage.setItem("strengthTrackerState",JSON.stringify(state))}
function isoDate(d=new Date()){return d.toISOString().slice(0,10)}
function weekStart(date=new Date()){
  const d=new Date(date); const day=(d.getDay()+6)%7; d.setDate(d.getDate()-day); d.setHours(0,0,0,0); return d;
}
function fmtDate(d){return new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric"}).format(d)}
function fmtTime(ts){return new Intl.DateTimeFormat("en-US",{hour:"numeric",minute:"2-digit"}).format(new Date(ts))}
function durationText(ms){
  const s=Math.max(0,Math.floor(ms/1000)), h=Math.floor(s/3600), m=Math.floor((s%3600)/60), sec=s%60;
  return h?`${h}:${String(m).padStart(2,"0")}:${String(sec).padStart(2,"0")}`:`${m}:${String(sec).padStart(2,"0")}`;
}
function toast(msg){const t=document.createElement("div");t.className="toast";t.textContent=msg;document.body.append(t);setTimeout(()=>t.remove(),1800)}
function prepareTimerAudio(){
  try{
    const AudioCtx=window.AudioContext||window.webkitAudioContext;
    if(!AudioCtx)return null;
    if(!timerAudioContext || timerAudioContext.state==="closed")timerAudioContext=new AudioCtx();
    if(timerAudioContext.state!=="running")timerAudioContext.resume().catch(()=>{});
    return timerAudioContext;
  }catch{return null}
}
async function playTimerAlert(){
  let session=null,previousType=null;
  const restoreSession=()=>{try{if(session)session.type=previousType}catch{}};
  try{
    // iPhone Web Audio can follow the Silent switch in its default audio mode.
    // Request playback only for the ding, then restore the previous audio mode.
    try{if(navigator.audioSession){session=navigator.audioSession;previousType=session.type;session.type="playback"}}catch{session=null}
    const ctx=prepareTimerAudio();
    if(!ctx)throw new Error("Audio is not supported");
    if(ctx.state!=="running")await ctx.resume();
    if(ctx.state!=="running")throw new Error("Audio is blocked");
    const now=ctx.currentTime,osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.type="sine";osc.frequency.setValueAtTime(1046.5,now);
    gain.gain.setValueAtTime(.0001,now);
    gain.gain.exponentialRampToValueAtTime(.4,now+.01);
    gain.gain.exponentialRampToValueAtTime(.0001,now+1);
    osc.connect(gain);gain.connect(ctx.destination);
    osc.onended=()=>{osc.disconnect();gain.disconnect();restoreSession()};
    osc.start(now);osc.stop(now+1.05);
    navigator.vibrate?.(200);
    return true;
  }catch{
    restoreSession();
    toast("Sound is blocked. Tap Test Ding to try again.");
    return false;
  }
}
async function testTimerDing(){
 const status=$("#soundTestStatus");
 if(status)status.textContent="Testing ding…";
 const started=await playTimerAlert();
 if(status)status.textContent=started?"Ding sent to your audio output. If you did not hear it, raise media volume and check Bluetooth/headphones.":"Sound could not start. Tap Test Ding again.";
}
async function checkForAppUpdate(){
 const status=$("#appUpdateStatus");if(status)status.textContent="Checking for an update…";
 if(!("serviceWorker" in navigator)){if(status)status.textContent="Close and reopen the tracker to update.";return}
 try{
 const registration=await navigator.serviceWorker.getRegistration();
 if(!registration){if(status)status.textContent="Reopen the tracker while connected to the internet.";return}
 const activate=worker=>{
 if(status)status.textContent="Loading update…";
 navigator.serviceWorker.addEventListener("controllerchange",()=>location.reload(),{once:true});
 worker.postMessage({type:"SKIP_WAITING"});
 };
 await registration.update();
 if(registration.waiting){activate(registration.waiting);return}
 if(registration.installing){
 const worker=registration.installing;
 worker.addEventListener("statechange",()=>{
 if(worker.state==="installed")activate(worker);
 else if(worker.state==="redundant"&&status)status.textContent="Update could not be installed. Try again.";
 });
 }else if(status)status.textContent="You have the latest version.";
 }catch{if(status)status.textContent="Could not check for updates. Check your internet connection and try again."}
}
function setHeader(title,subtitle="",back=false){$("#screenTitle").textContent=title;$("#screenSubtitle").textContent=subtitle;$("#backBtn").classList.toggle("hidden",!back)}
function navigate(name){currentScreen=name;document.querySelectorAll(".nav-btn").forEach(b=>b.classList.toggle("active",b.dataset.screen===name));render()}

function ensureWeek(){
  const start=isoDate(weekStart()); if(!state.weekly[start]) state.weekly[start]={strength:[],cardio:[],rest:[]}; return [start,state.weekly[start]]
}
function render(){
  stopTimer();
  if(currentScreen==="dashboard") renderDashboard();
  else if(currentScreen==="history") renderHistory();
  else if(currentScreen==="exercises") renderExercises();
  else if(currentScreen==="progress") renderProgress();
  else if(currentScreen==="more") renderMore();
  else if(currentScreen==="strength") renderStrengthList();
  else if(currentScreen==="exercise") renderExerciseEntry();
  else if(currentScreen==="summary") renderSummary();
}
function renderDashboard(){
  setHeader("This Week",`${fmtDate(weekStart())} – ${fmtDate(new Date(weekStart().getTime()+6*864e5))}`);
  const [wk, data]=ensureWeek(); const days=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
  const dayDates=days.map((_,i)=>isoDate(new Date(weekStart().getTime()+i*864e5)));
  const card=(type,label,target,emoji)=>`
    <div class="card">
      <div class="row"><h3>${emoji} ${label} (${data[type].length} of ${target})</h3><span class="pill">${target} target</span></div>
      <div class="small muted">Check off each day completed</div>
      <div class="week-grid" style="margin-top:12px">
        ${days.map((d,i)=>`<div><div class="day-label">${d}</div><button class="day-check ${data[type].includes(dayDates[i])?`checked ${type}`:""}" data-check="${type}" data-date="${dayDates[i]}">${data[type].includes(dayDates[i])?"✓":""}</button></div>`).join("")}
      </div>
    </div>`;
  const weekWorkouts=state.workouts.filter(w=>w.date>=wk);
  const totalMs=weekWorkouts.reduce((s,w)=>s+(w.durationMs||0),0);
  const calories=weekWorkouts.reduce((s,w)=>s+(Number(w.apple?.activeCalories)||0),0);
  screen.innerHTML=card("strength","Strength Workouts",3,"🏋️")+card("cardio","Cardio Workouts",2,"💙")+card("rest","Rest Days",2,"🛏️")+`
    <div class="metric-grid">
      <div class="metric"><div class="muted small">Total Workout Time</div><div class="value">${Math.round(totalMs/60000)} min</div></div>
      <div class="metric"><div class="muted small">Active Calories</div><div class="value">${calories.toLocaleString()}</div></div>
    </div>
    <div class="card stack">
      <button class="btn green" id="startStrength">🏋️ Start Strength Workout</button>
      <button class="btn blue" id="addCardio">💙 Add Cardio Workout</button>
      <button class="btn purple" id="recordRest">🛏️ Record Rest Day</button>
    </div>`;
  document.querySelectorAll("[data-check]").forEach(btn=>btn.onclick=()=>toggleDay(btn.dataset.check,btn.dataset.date));
  $("#startStrength").onclick=startStrength;
  $("#addCardio").onclick=()=>openCardioModal();
  $("#recordRest").onclick=()=>toggleDay("rest",isoDate());
}
function toggleDay(type,date){
  const [,d]=ensureWeek();
  const otherTypes=["strength","cardio","rest"].filter(t=>t!==type);
  otherTypes.forEach(t=>d[t]=d[t].filter(x=>x!==date));
  d[type]=d[type].includes(date)?d[type].filter(x=>x!==date):[...d[type],date];
  saveState();renderDashboard();
}
function startStrength(){
  if(state.activeWorkout && confirm("Resume the unfinished strength workout?")){currentScreen="strength";render();return}
  if(!visibleExercises().length){toast("Show at least one machine in Exercises first");navigate("exercises");return}
  state.activeWorkout={id:crypto.randomUUID(),type:"strength",date:isoDate(),startTs:Date.now(),currentIndex:0,exercises:visibleExercises().map(e=>({name:e.name,status:"not-started",weight:state.settings[e.name].weight,reps:["","",""],effort:"Good",pain:"None",notes:"",recommendation:""}))};
  saveState(); currentScreen="strength"; render();
}
function renderStrengthList(){
 const w=state.activeWorkout;if(!w){navigate("dashboard");return}
 const done=w.exercises.filter(e=>e.status==="done").length;
 setHeader("Strength Workout",`${fmtDate(new Date(w.startTs))} • ${fmtTime(w.startTs)}`,true);
 screen.innerHTML=`<div class="card"><div class="metric-grid"><div class="metric"><div class="small muted">Exercises Completed</div><div class="value">${done}/${w.exercises.length}</div></div><div class="metric"><div class="small muted">Elapsed</div><div class="value" id="elapsed">${durationText(Date.now()-w.startTs)}</div></div></div></div>
 <div class="card" style="padding:0">${workoutItems().map((item,n)=>`<div class="exercise-item ${item.current?"current":""}" data-ex-index="${item.indices[0]}"><div>${n+1}</div><div><strong>${item.title}</strong><div class="small muted">${item.pair?`${item.pair.labels.join(" → ")} • 3 rounds`:"3 sets"}</div></div><div class="status-dot ${item.status==="done"?"done":item.status==="skipped"?"skipped":item.current?"current":""}">${item.status==="done"?"✓":item.status==="skipped"?"–":item.current?"▶":""}</div></div>`).join("")}</div>
 <div class="btn-row"><button class="btn outline" id="jumpBtn">Jump to Exercise</button><button class="btn red" id="endWorkout">End Workout</button></div>`;
 document.querySelectorAll("[data-ex-index]").forEach(el=>el.onclick=()=>openExercise(Number(el.dataset.exIndex)));
 $("#jumpBtn").onclick=openJumpModal;$("#endWorkout").onclick=()=>finishWorkout(true);
 const id=setInterval(()=>{const e=$("#elapsed");if(e)e.textContent=durationText(Date.now()-w.startTs);else clearInterval(id)},1000);
}
function openExercise(i){state.activeWorkout.currentIndex=i;saveState();currentScreen="exercise";render()}
function renderExerciseEntry(){
  const pair=workoutPair(state.activeWorkout?.currentIndex);if(pair){renderPairedEntry(pair);return}
  const w=state.activeWorkout, i=w.currentIndex, ex=w.exercises[i], settings=state.settings[ex.name];
  setHeader(ex.name,`${i+1} of ${w.exercises.length}`,true);
  screen.innerHTML=`
    <div class="card">
      <div class="row"><div><div class="small muted">Current Weight / Plate</div><div class="big-number"><input id="weight" type="number" inputmode="decimal" value="${ex.weight}" style="width:130px;font-size:30px;text-align:center"> lb</div></div>
      <button class="btn outline" id="settingsBtn" style="width:auto">Machine Settings</button></div>
      <div class="small muted" style="margin-top:8px">${settings.seat?`Seat ${settings.seat} • `:""}${settings.backPad?`Back ${settings.backPad} • `:""}${settings.leg?`Leg ${settings.leg} • `:""}${settings.start?`Start ${settings.start}`:""}</div>
    </div>
    <div class="card">
      <div class="set-grid header"><div>Set</div><div>Reps</div><div>20-sec rest</div></div>
      ${[0,1,2].map(s=>`<div class="set-grid" style="margin-top:10px"><div><strong>${s+1}</strong></div><input class="rep-input" data-set="${s}" type="number" inputmode="numeric" min="0" value="${ex.reps[s]}"><button class="btn ${s<2?"blue":"gray"} save-set" data-set="${s}" style="padding:11px">${ex.reps[s]?"Update":"Save"}</button></div>`).join("")}
      <div id="timerArea"></div>
    </div>
    <div class="card stack">
      <label>Notes (optional)<textarea id="notes" rows="2" placeholder="How did it feel?">${ex.notes||""}</textarea></label>
      <div><div class="small" style="font-weight:700;margin-bottom:7px">How did that feel?</div><div class="segmented" id="effortSeg">${["Easy","Good","Hard","Very Hard"].map(x=>`<button data-val="${x}" class="${ex.effort===x?"selected":""}">${x}</button>`).join("")}</div></div>
      <div><div class="small" style="font-weight:700;margin-bottom:7px">Pain / discomfort</div><div class="segmented" id="painSeg">${["None","Mild","Moderate","Severe"].map(x=>`<button data-val="${x}" class="${ex.pain===x?"selected":""}">${x}</button>`).join("")}</div></div>
    </div>
    <div class="btn-row"><button class="btn outline" id="skipExercise">Skip Exercise</button><button class="btn green" id="completeExercise">Complete Exercise</button></div>`;
  $("#weight").onchange=e=>{ex.weight=e.target.value;saveState()};
  $("#notes").onchange=e=>{ex.notes=e.target.value;saveState()};
  $("#settingsBtn").onclick=()=>openSettingsModal(ex.name);
  document.querySelectorAll(".save-set").forEach(b=>b.onclick=()=>saveSet(Number(b.dataset.set)));
  document.querySelectorAll("#effortSeg button").forEach(b=>b.onclick=()=>selectSeg("effort",b.dataset.val));
  document.querySelectorAll("#painSeg button").forEach(b=>b.onclick=()=>selectSeg("pain",b.dataset.val));
  $("#skipExercise").onclick=()=>{ex.status="skipped";advanceExercise()};
  $("#completeExercise").onclick=completeExercise;
}
function selectSeg(field,val){state.activeWorkout.exercises[state.activeWorkout.currentIndex][field]=val;saveState();renderExerciseEntry()}
function saveSet(s){
  const ex=state.activeWorkout.exercises[state.activeWorkout.currentIndex];
  ex.reps[s]=document.querySelector(`[data-set="${s}"].rep-input`).value;
  ex.weight=$("#weight").value; ex.notes=$("#notes").value; saveState();
  if(s<2){startTimer()}else{toast("Set 3 saved")}
}
function startTimer(){
  prepareTimerAudio();
  stopTimer(); timerRemaining=20; timerPaused=false;
  renderTimer(); timerId=setInterval(()=>{if(!timerPaused){timerRemaining--;renderTimer();if(timerRemaining<=0){stopTimer();playTimerAlert();toast("Rest complete")}}},1000);
}
function renderTimer(){
  const a=$("#timerArea"); if(!a)return;
  a.innerHTML=`<div class="timer">${String(Math.floor(timerRemaining/60)).padStart(2,"0")}:${String(timerRemaining%60).padStart(2,"0")}</div>
  <div class="timer-controls"><button id="pauseT">${timerPaused?"Resume":"Pause"}</button><button id="restartT">Restart</button><button id="addT">+20 sec</button><button id="skipT">Skip</button></div>`;
  $("#pauseT").onclick=()=>{timerPaused=!timerPaused;renderTimer()};
  $("#restartT").onclick=()=>{timerRemaining=20;timerPaused=false;renderTimer()};
  $("#addT").onclick=()=>{timerRemaining+=20;renderTimer()};
  $("#skipT").onclick=()=>{stopTimer();a.innerHTML=""};
}
function stopTimer(){if(timerId)clearInterval(timerId);timerId=null}
function recommendation(ex){
  const reps=ex.reps.map(Number);
  if(ex.pain!=="None" || ex.status==="skipped" || reps.some(r=>!r)) return "Review";
  if(reps.some(r=>r<5)) return "Decrease";
  if(reps.some(r=>r>=20) || reps.every(r=>r>=15)) return "Increase";
  return "Stay";
}
function completeExercise(){
  const ex=state.activeWorkout.exercises[state.activeWorkout.currentIndex];
  ex.weight=$("#weight").value; ex.notes=$("#notes").value;
  if(ex.reps.some(r=>r==="")){toast("Enter all three sets or skip the exercise");return}
  ex.status="done";ex.recommendation=recommendation(ex);saveState();
  openResultModal(ex);
}
function openResultModal(ex,onNext=advanceExercise){
  const cls=ex.recommendation.toLowerCase();
  const suggested=ex.recommendation==="Increase"?nextWeight(ex.weight,1):ex.recommendation==="Decrease"?nextWeight(ex.weight,-1):ex.weight;
  openModal(`${ex.name} Result`,`<div class="recommendation ${cls}">
    <div class="small">RECOMMENDATION</div><div class="big-number">${ex.recommendation.toUpperCase()}</div>
    <div>${ex.recommendation==="Increase"?"You met the increase rule. Review and choose the weight for your next workout.":ex.recommendation==="Decrease"?"A set was below 5 reps. Review and choose a lower weight for your next workout.":ex.recommendation==="Review"?"Pain, skipped work, or incomplete data means no automatic increase.":"The progression rule suggests keeping the same weight."}</div>
  </div><div class="card" style="margin-top:14px"><label>Weight for next workout<div class="weight-stepper"><button type="button" id="minusWeight">−</button><input id="nextWeightInput" type="number" inputmode="decimal" value="${suggested||""}"><button type="button" id="plusWeight">+</button></div></label><div class="small muted" style="margin-top:8px">You can lower or raise this before accepting.</div></div><div class="stack"><button class="btn green" id="acceptRec">Accept Weight & Continue</button><button class="btn outline" id="keepWeight">Keep Current Weight</button></div>`);
  $("#minusWeight").onclick=()=>{$("#nextWeightInput").value=Math.max(0,(Number($("#nextWeightInput").value)||0)-5)};
  $("#plusWeight").onclick=()=>{$("#nextWeightInput").value=(Number($("#nextWeightInput").value)||0)+5};
  $("#acceptRec").onclick=()=>{state.settings[ex.name].weight=$("#nextWeightInput").value;ex.acceptedNextWeight=$("#nextWeightInput").value;saveState();$("#modal").close();onNext()};
  $("#keepWeight").onclick=()=>{state.settings[ex.name].weight=ex.weight;ex.acceptedNextWeight=ex.weight;saveState();$("#modal").close();onNext()};
}
function nextWeight(w,dir){const n=Number(w);return Number.isFinite(n)&&n?String(Math.max(0,n+dir*5)):w}
function advanceExercise(){
  const w=state.activeWorkout;let next=w.exercises.findIndex((e,i)=>i>w.currentIndex&&e.status==="not-started");
  if(next<0)next=w.exercises.findIndex(e=>e.status==="not-started");
  if(next<0){finishWorkout(false);return}
  w.currentIndex=next;saveState();currentScreen="exercise";render();
}
function finishWorkout(confirmEnd){
  const w=state.activeWorkout;if(!w)return;
  if(confirmEnd && !confirm("End this workout and save what you completed?"))return;
  w.endTs=Date.now();w.durationMs=w.endTs-w.startTs;w.completed=w.exercises.filter(e=>e.status==="done").length;
  state.workouts.push(w);
  const [,week]=ensureWeek();if(!week.strength.includes(w.date))week.strength.push(w.date);
  state.lastWorkout=w;state.activeWorkout=null;saveState();currentScreen="summary";render();
}
function renderSummary(){
  const w=state.lastWorkout;if(!w){navigate("dashboard");return}
  setHeader("Workout Summary",`${fmtDate(new Date(w.startTs))}`,true);
  const counts={Increase:0,Stay:0,Decrease:0,Review:0};w.exercises.forEach(e=>{if(counts[e.recommendation]!==undefined)counts[e.recommendation]++});
  const reps=w.exercises.reduce((s,e)=>s+e.reps.reduce((a,r)=>a+(Number(r)||0),0),0);
  screen.innerHTML=`<div class="card" style="text-align:center"><div style="font-size:58px">✅</div><h2>Workout Complete!</h2><div class="muted">${fmtTime(w.startTs)} – ${fmtTime(w.endTs)}</div></div>
  <div class="metric-grid">
    <div class="metric"><div class="small muted">Total Time</div><div class="value">${durationText(w.durationMs)}</div></div>
    <div class="metric"><div class="small muted">Exercises</div><div class="value">${w.completed}/${w.exercises.length}</div></div>
    <div class="metric"><div class="small muted">Total Sets</div><div class="value">${w.exercises.filter(e=>e.status==="done").length*3}</div></div>
    <div class="metric"><div class="small muted">Total Reps</div><div class="value">${reps}</div></div>
  </div>
  <div class="card stack"><h3>Weight Recommendations</h3>${Object.entries(counts).map(([k,v])=>`<div class="row"><span>${k}</span><strong>${v}</strong></div>`).join("")}</div>
  <button class="btn blue" id="appleEntry">Enter Apple Watch Data</button>`;
  $("#appleEntry").onclick=()=>openAppleModal(w);
}
function openAppleModal(w,fromHistory=false){
  openModal("Apple Watch Data",`<div class="stack">
    <label>Workout type<select id="awType"><option ${w.apple?.type==="Traditional Strength Training"?"selected":""}>Traditional Strength Training</option><option ${w.apple?.type==="Indoor Cycle"?"selected":""}>Indoor Cycle</option><option ${w.apple?.type==="Outdoor Walk"?"selected":""}>Outdoor Walk</option><option ${w.apple?.type==="Indoor Walk"?"selected":""}>Indoor Walk</option><option ${w.apple?.type==="Elliptical"?"selected":""}>Elliptical</option></select></label>
    <div class="form-grid"><label>Start time<input id="awStart" type="time" value="${new Date(w.startTs).toTimeString().slice(0,5)}"></label><label>End time<input id="awEnd" type="time" value="${new Date(w.endTs).toTimeString().slice(0,5)}"></label></div>
    <div class="form-grid"><label>Active calories<input id="awActive" type="number" value="${w.apple?.activeCalories||""}"></label><label>Total calories<input id="awTotal" type="number" value="${w.apple?.totalCalories||""}"></label></div>
    <div class="form-grid"><label>Average HR<input id="awAvg" type="number" value="${w.apple?.avgHR||""}"></label><label>Heart-rate range<input id="awRange" placeholder="96–156" value="${w.apple?.range||""}"></label></div>
    <label>Apple Watch effort (1–10)<input id="awEffort" type="number" min="1" max="10" value="${w.apple?.effort||""}"></label>
    <button class="btn blue" id="saveApple">Save Apple Watch Data</button></div>`);
  $("#saveApple").onclick=()=>{w.apple={type:$("#awType").value,start:$("#awStart").value,end:$("#awEnd").value,activeCalories:$("#awActive").value,totalCalories:$("#awTotal").value,avgHR:$("#awAvg").value,range:$("#awRange").value,effort:$("#awEffort").value};saveState();$("#modal").close();toast("Apple Watch data saved");navigate(fromHistory?"history":"dashboard")};
}
function openEditWorkout(i){
  const w=state.workouts[i];
  if(w.type==="cardio"){
    openModal("Edit Cardio Workout",`<div class="stack"><label>Date<input id="eDate" type="date" value="${w.date}"></label><label>Activity<select id="eType">${["Recumbent Bike","Walk","Elliptical","Combination"].map(x=>`<option ${w.activity===x?"selected":""}>${x}</option>`).join("")}</select></label><div class="form-grid"><label>Duration (minutes)<input id="eDur" type="number" value="${Math.round((w.durationMs||0)/60000)}"></label><label>Distance<input id="eDist" type="number" step=".01" value="${w.distance||""}"></label></div><div class="form-grid"><label>Resistance / level<input id="eLevel" value="${w.level||""}"></label><label>Pace / speed<input id="ePace" value="${w.pace||""}"></label></div><label>Notes<textarea id="eNotes">${w.notes||""}</textarea></label><button class="btn blue" id="saveEdit">Save Changes</button><button class="btn red" id="deleteEdit">Delete Workout</button></div>`);
    $("#saveEdit").onclick=()=>{Object.assign(w,{date:$("#eDate").value,activity:$("#eType").value,durationMs:(Number($("#eDur").value)||0)*60000,distance:$("#eDist").value,level:$("#eLevel").value,pace:$("#ePace").value,notes:$("#eNotes").value});saveState();$("#modal").close();renderHistory()};
  }else{
    openModal("Edit Strength Workout",`<div class="stack"><label>Date<input id="eDate" type="date" value="${w.date}"></label><label>Duration (minutes)<input id="eDur" type="number" value="${Math.round((w.durationMs||0)/60000)}"></label><div class="small muted">Edit any completed or skipped exercise below.</div>${w.exercises.map((e,ei)=>`<button class="btn ${e.status==="skipped"?"purple":e.status==="done"?"green":"outline"} edit-hist-ex" data-ei="${ei}">${ei+1}. ${e.name} — ${e.status}</button>`).join("")}<button class="btn blue" id="saveEdit">Save Workout Details</button><button class="btn red" id="deleteEdit">Delete Workout</button></div>`);
    document.querySelectorAll(".edit-hist-ex").forEach(b=>b.onclick=()=>openHistoricalExerciseEditor(i,Number(b.dataset.ei)));
    $("#saveEdit").onclick=()=>{w.date=$("#eDate").value;w.durationMs=(Number($("#eDur").value)||0)*60000;w.completed=w.exercises.filter(e=>e.status==="done").length;saveState();$("#modal").close();renderHistory()};
  }
  $("#deleteEdit").onclick=()=>{if(confirm("Delete this workout?")){state.workouts.splice(i,1);saveState();$("#modal").close();renderHistory()}};
}
function openHistoricalExerciseEditor(workoutIndex,exerciseIndex){
  const w=state.workouts[workoutIndex],ex=w.exercises[exerciseIndex];
  openModal(`Edit ${ex.name}`,`<div class="stack"><label>Status<select id="hxStatus"><option value="done" ${ex.status==="done"?"selected":""}>Completed</option><option value="skipped" ${ex.status==="skipped"?"selected":""}>Skipped</option><option value="not-started" ${ex.status==="not-started"?"selected":""}>Not started</option></select></label><label>Weight<input id="hxWeight" type="number" value="${ex.weight||""}"></label><div class="form-grid">${[0,1,2].map(s=>`<label>Set ${s+1} reps<input class="hxRep" data-s="${s}" type="number" value="${ex.reps[s]||""}"></label>`).join("")}</div><label>Effort<select id="hxEffort">${["Easy","Good","Hard","Very Hard"].map(x=>`<option ${ex.effort===x?"selected":""}>${x}</option>`).join("")}</select></label><label>Pain<select id="hxPain">${["None","Mild","Moderate","Severe"].map(x=>`<option ${ex.pain===x?"selected":""}>${x}</option>`).join("")}</select></label><label>Notes<textarea id="hxNotes">${ex.notes||""}</textarea></label><button class="btn blue" id="saveHx">Save Exercise</button></div>`);
  $("#saveHx").onclick=()=>{ex.status=$("#hxStatus").value;ex.weight=$("#hxWeight").value;ex.reps=[...document.querySelectorAll(".hxRep")].map(x=>x.value);ex.effort=$("#hxEffort").value;ex.pain=$("#hxPain").value;ex.notes=$("#hxNotes").value;ex.recommendation=ex.status==="done"?recommendation(ex):"";w.completed=w.exercises.filter(x=>x.status==="done").length;saveState();$("#modal").close();toast("Exercise updated");renderHistory()};
}
function openCardioModal(){
  openModal("Add Cardio Workout",`<div class="stack">
    <label>Date<input id="cDate" type="date" value="${isoDate()}"></label>
    <label>Activity<select id="cType"><option>Recumbent Bike</option><option>Walk</option><option>Elliptical</option><option>Combination</option></select></label>
    <div class="form-grid"><label>Duration (minutes)<input id="cDur" type="number"></label><label>Distance<input id="cDist" type="number" step=".01"></label></div>
    <div class="form-grid"><label>Resistance / level<input id="cLevel"></label><label>Pace / speed<input id="cPace"></label></div>
    <div class="form-grid"><label>Active calories<input id="cCal" type="number"></label><label>Average HR<input id="cHR" type="number"></label></div>
    <label>Effort (1–10)<input id="cEffort" type="number" min="1" max="10"></label>
    <label>Notes<textarea id="cNotes"></textarea></label>
    <button class="btn blue" id="saveCardio">Save Cardio Workout</button></div>`);
  $("#saveCardio").onclick=()=>{const w={id:crypto.randomUUID(),type:"cardio",date:$("#cDate").value,startTs:Date.now(),durationMs:(Number($("#cDur").value)||0)*60000,activity:$("#cType").value,distance:$("#cDist").value,level:$("#cLevel").value,pace:$("#cPace").value,apple:{activeCalories:$("#cCal").value,avgHR:$("#cHR").value,effort:$("#cEffort").value},notes:$("#cNotes").value};state.workouts.push(w);const [,week]=ensureWeek();if(!week.cardio.includes(w.date))week.cardio.push(w.date);saveState();$("#modal").close();toast("Cardio workout saved");renderDashboard()};
}
function openSettingsModal(name){
  const s=state.settings[name];
  openModal(`${name} Settings`,`<div class="stack"><div class="form-grid"><label>Seat<input id="sSeat" value="${s.seat||""}"></label><label>Back pad<input id="sBack" value="${s.backPad||""}"></label></div><div class="form-grid"><label>Leg setting<input id="sLeg" value="${s.leg||""}"></label><label>Start position<input id="sStart" value="${s.start||""}"></label></div><label>Other<input id="sOther" value="${s.other||""}"></label><button class="btn blue" id="saveSettings">Save Settings</button></div>`);
  $("#saveSettings").onclick=()=>{Object.assign(s,{seat:$("#sSeat").value,backPad:$("#sBack").value,leg:$("#sLeg").value,start:$("#sStart").value,other:$("#sOther").value});saveState();$("#modal").close();currentScreen==="exercise"?renderExerciseEntry():renderExercises()};
}
function openJumpModal(){
 openModal("Jump to Exercise",`<div class="stack">${workoutItems().map((item,i)=>`<button class="btn ${item.status==="done"?"green":"outline"} jump" data-i="${item.indices[0]}">${i+1}. ${item.title}${item.status==="done"?" — COMPLETE":item.status==="skipped"?" — SKIPPED":""}</button>`).join("")}</div>`);
 document.querySelectorAll(".jump").forEach(b=>b.onclick=()=>{$("#modal").close();openExercise(Number(b.dataset.i))});
}
function openModal(title,html){$("#modalTitle").textContent=title;$("#modalBody").innerHTML=html;$("#modal").showModal()}
function renderHistory(){
  setHeader("History","Saved workouts");
  const rows=[...state.workouts].map((w,i)=>({w,i})).reverse();
  screen.innerHTML=rows.length?rows.map(({w,i})=>`<div class="card"><div class="row"><div><strong>${w.type==="strength"?"Strength":w.activity||"Cardio"}</strong><div class="small muted">${w.date}</div></div><div style="text-align:right"><strong>${Math.round((w.durationMs||0)/60000)} min</strong><div class="small muted">${w.apple?.activeCalories||0} active cal</div></div></div><div class="btn-row" style="margin-top:12px"><button class="btn outline edit-workout" data-i="${i}">Edit Workout</button>${w.type==="strength"?`<button class="btn blue apple-workout" data-i="${i}">${w.apple?"Edit":"Add"} Apple Watch</button>`:""}</div></div>`).join(""):`<div class="card muted">No workouts recorded yet.</div>`;
  document.querySelectorAll(".edit-workout").forEach(b=>b.onclick=()=>openEditWorkout(Number(b.dataset.i)));
  document.querySelectorAll(".apple-workout").forEach(b=>b.onclick=()=>openAppleModal(state.workouts[Number(b.dataset.i)],true));
}
function renderExercises(){
 setHeader("Exercises","Choose machines and workout order");
 const items=orderedExercises();
 screen.innerHTML=`<div class="card"><strong>${visibleExercises().length} of ${items.length} machines shown</strong><p class="small muted">Use the arrows to change workout order. Hidden machines keep their weights, settings, and history. Changes apply to your next new workout. Leg Press + Calf Raises and Right + Left Leg Extension share a workout screen when both are shown.</p></div>`+
 items.map((e,i)=>{const s=state.settings[e.name],hidden=state.hiddenExercises.includes(e.name);return `<div class="card ${hidden?"machine-hidden":""}">
 <div class="row"><div><strong>${e.name}</strong><div class="small muted">${e.group} • ${hidden?"Hidden":"Shown"}</div></div><strong>${s.weight||"—"}${s.weight?" lb":""}</strong></div>
 <div class="machine-controls">
 <button class="btn outline edit-ex" data-name="${e.name}">Settings</button>
 <button class="btn gray toggle-ex" data-name="${e.name}" aria-label="${hidden?"Show":"Hide"} ${e.name}">${hidden?"Show":"Hide"}</button>
 <button class="btn gray move-ex" data-index="${i}" data-direction="-1" aria-label="Move ${e.name} up" ${i===0?"disabled":""}>↑</button>
 <button class="btn gray move-ex" data-index="${i}" data-direction="1" aria-label="Move ${e.name} down" ${i===items.length-1?"disabled":""}>↓</button>
 </div></div>`}).join("");
 document.querySelectorAll(".edit-ex").forEach(b=>b.onclick=()=>openSettingsModal(b.dataset.name));
 document.querySelectorAll(".toggle-ex").forEach(b=>b.onclick=()=>{
 const name=b.dataset.name;
 state.hiddenExercises=state.hiddenExercises.includes(name)?state.hiddenExercises.filter(n=>n!==name):[...state.hiddenExercises,name];
 saveState();renderExercises();
 [...document.querySelectorAll(".toggle-ex")].find(el=>el.dataset.name===name)?.focus({preventScroll:true});
 });
 document.querySelectorAll(".move-ex").forEach(b=>b.onclick=()=>{
 const i=Number(b.dataset.index),next=i+Number(b.dataset.direction);
 if(next<0||next>=state.exerciseOrder.length)return;
 [state.exerciseOrder[i],state.exerciseOrder[next]]=[state.exerciseOrder[next],state.exerciseOrder[i]];
 saveState();renderExercises();
 document.querySelector(`.move-ex[data-index="${next}"][data-direction="${b.dataset.direction}"]`)?.focus({preventScroll:true});
 });
}
function renderProgress(){
  setHeader("Progress","Strength trends");
  const strength=state.workouts.filter(w=>w.type==="strength");
  const pending=EXERCISES.map(e=>({name:e.name,weight:state.settings[e.name].weight,last:[...strength].reverse().flatMap(w=>w.exercises).find(x=>x.name===e.name&&x.recommendation)}));
  screen.innerHTML=`<div class="card"><h3>Overview</h3><div class="metric-grid"><div class="metric"><div class="small muted">Strength workouts</div><div class="value">${strength.length}</div></div><div class="metric"><div class="small muted">Total sets</div><div class="value">${strength.reduce((s,w)=>s+w.exercises.filter(e=>e.status==="done").length*3,0)}</div></div></div></div><div class="card"><h3>Next-Workout Weight Review</h3><div class="small muted" style="margin-bottom:10px">This shows the accepted weight currently stored for each exercise.</div>${pending.map(p=>`<div class="row review-row"><span>${p.name}</span><span><strong>${p.weight||"—"}${p.weight?" lb":""}</strong>${p.last?`<div class="small muted">${p.last.recommendation}</div>`:""}</span></div>`).join("")}</div>`+
  EXERCISES.map(e=>{const hist=strength.flatMap(w=>w.exercises.filter(x=>x.name===e.name&&x.status==="done").map(x=>({date:w.date,weight:x.weight,reps:x.reps}))).slice(-3);return `<div class="card"><strong>${e.name}</strong>${hist.length?hist.map(h=>`<div class="row small" style="margin-top:8px"><span>${h.date}</span><span>${h.weight||"—"} lb • ${h.reps.join("/")}</span></div>`).join(""):`<div class="small muted" style="margin-top:8px">No completed sets yet.</div>`}</div>`}).join("");
}
function renderMore(){
  setHeader("More","Data and app settings");
  screen.innerHTML=`<div class="card stack"><h3>Timer Sound</h3><button class="btn blue" id="testDing">Test Ding</button><div class="small muted" id="soundTestStatus" role="status">Keep the tracker open during rests. Sound uses your media volume and current audio output.</div></div><div class="card stack"><h3>App Update</h3><div class="small muted">Version 6 • iPhone sound fix</div><button class="btn outline" id="checkUpdate">Check for Update</button><div class="small muted" id="appUpdateStatus" role="status"></div></div><div class="card stack"><button class="btn blue" id="exportCSV">Export Spreadsheet CSV</button><button class="btn outline" id="exportJSON">Export Backup JSON</button><label>Import Backup JSON<input id="importJSON" type="file" accept="application/json"></label><button class="btn red" id="resetData">Erase All Data</button></div>
  <div class="card"><h3>Progression Rules</h3><p>Increase one plate when all three sets reach 15 or more reps, or any set reaches 20 reps.</p><p>Decrease one plate when any completed set is below 5 reps.</p><p>Otherwise stay at the same weight. Pain or incomplete work triggers Review.</p></div>`;
  $("#testDing").onclick=testTimerDing;$("#checkUpdate").onclick=checkForAppUpdate;
  $("#exportCSV").onclick=exportCSV;$("#exportJSON").onclick=exportJSON;
  $("#importJSON").onchange=importJSON;
  $("#resetData").onclick=()=>{if(confirm("Erase all app data?")){localStorage.removeItem("strengthTrackerState");state=structuredClone(defaultState);render()}};
}
function exportCSV(){
  const rows=[["Workout Date","Workout Type","Exercise / Activity","Side","Weight","Set","Reps","Duration Minutes","Distance","Resistance Level","Active Calories","Average HR","Effort","Pain","Recommendation","Notes"]];
  state.workouts.forEach(w=>{
    if(w.type==="strength")w.exercises.forEach(e=>e.reps.forEach((r,i)=>rows.push([w.date,"Strength",e.name,EXERCISES.find(x=>x.name===e.name)?.side||"",e.weight,i+1,r,Math.round((w.durationMs||0)/60000),"","",w.apple?.activeCalories||"",w.apple?.avgHR||"",e.effort,e.pain,e.recommendation,e.notes||""])));
    else rows.push([w.date,"Cardio",w.activity||"","","","","",Math.round((w.durationMs||0)/60000),w.distance||"",w.level||"",w.apple?.activeCalories||"",w.apple?.avgHR||"",w.apple?.effort||"","","",w.notes||""]);
  });
  const csv=rows.map(r=>r.map(v=>`"${String(v??"").replaceAll('"','""')}"`).join(",")).join("\n");
  downloadBlob(csv,"strength-cardio-workouts.csv","text/csv");
}
function exportJSON(){downloadBlob(JSON.stringify(state,null,2),"strength-tracker-backup.json","application/json")}
function importJSON(e){const f=e.target.files[0];if(!f)return;const r=new FileReader();r.onload=()=>{try{state=normalizeState(JSON.parse(r.result));saveState();toast("Backup imported");renderMore()}catch{alert("That file could not be imported.")}};r.readAsText(f)}
function downloadBlob(text,name,type){const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
document.querySelectorAll(".nav-btn").forEach(b=>b.onclick=()=>navigate(b.dataset.screen));
$("#backBtn").onclick=()=>{if(currentScreen==="exercise")currentScreen="strength";else if(currentScreen==="strength"||currentScreen==="summary")currentScreen="dashboard";else currentScreen="dashboard";render()};
$("#menuBtn").onclick=()=>navigate("more");
if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js");
render();

function workoutPair(index){
 const w=state.activeWorkout;if(!w)return null;
 const pairs=[
 {title:"Leg Press + Calf Raises",names:["Leg Press","Calf Raises"],labels:["Leg Press","Calf Raises"]},
 {title:"Single-Leg Extension",names:["Leg Extension (Right)","Leg Extension (Left)"],labels:["Right Leg","Left Leg"]}
 ];
 const pair=pairs.find(p=>p.names.includes(w.exercises[index]?.name));
 if(!pair)return null;
 const indices=pair.names.map(name=>w.exercises.findIndex(e=>e.name===name));
 return indices.every(i=>i>=0)?{...pair,indices}:null;
}
function workoutItems(){
 const w=state.activeWorkout,seen=new Set(),items=[];
 w.exercises.forEach((e,i)=>{
 if(seen.has(i))return;
 const pair=workoutPair(i),indices=pair?pair.indices:[i];
 indices.forEach(n=>seen.add(n));
 const statuses=indices.map(n=>w.exercises[n].status);
 items.push({indices,title:pair?pair.title:e.name,pair,
 status:statuses.every(s=>s==="done")?"done":statuses.every(s=>s==="skipped")?"skipped":"not-started",
 current:indices.includes(w.currentIndex)});
 });
 return items;
}
function pairRepsValid(pair,round=null){
 return pair.indices.every(i=>(round===null?state.activeWorkout.exercises[i].reps:[state.activeWorkout.exercises[i].reps[round]]).every(r=>String(r).trim()!==""&&Number.isFinite(Number(r))&&Number(r)>=0));
}
function capturePairInputs(pair){
 pair.indices.forEach((index,p)=>{
 const ex=state.activeWorkout.exercises[index];
 ex.weight=$(`#pairWeight${p}`).value;ex.notes=$(`#pairNotes${p}`).value;
 ex.effort=$(`#pairEffort${p}`).value;ex.pain=$(`#pairPain${p}`).value;
 ex.reps=[0,1,2].map(round=>$(`#pairRep${p}_${round}`).value);
 });
 saveState();
}
function renderPairedEntry(pair){
 const w=state.activeWorkout;
 setHeader(pair.title,"3 rounds • Alternate both exercises",true);
 const escape=value=>String(value??"").replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
 screen.innerHTML=`<div class="card"><strong>${pair.labels[0]} → ${pair.labels[1]} → Rest</strong><p class="small muted">Complete both exercises in each round before starting the next round. Weights and reps are saved separately.</p>
 <div class="pair-columns">${pair.indices.map((index,p)=>{const ex=w.exercises[index];return `<div class="stack"><label>${pair.labels[p]} weight (lb)<input class="pair-input" id="pairWeight${p}" type="number" inputmode="decimal" min="0" value="${escape(ex.weight)}"></label><button class="btn outline pair-settings" data-p="${p}">Machine Settings</button></div>`}).join("")}</div></div>
 ${[0,1,2].map(round=>`<div class="card"><h3>Round ${round+1}</h3><div class="pair-columns">${pair.indices.map((index,p)=>`<label>${p+1}. ${pair.labels[p]} reps<input class="pair-input rep-input" id="pairRep${p}_${round}" type="number" inputmode="numeric" min="0" step="1" value="${escape(w.exercises[index].reps[round])}"></label>`).join("")}</div>
 <button class="btn ${round<2?"blue":"gray"} save-round" data-round="${round}" style="margin-top:12px">${round<2?"Save Round & Start 20-sec Rest":"Save Round 3"}</button><div id="pairTimer${round}"></div></div>`).join("")}
 ${pair.indices.map((index,p)=>{const ex=w.exercises[index];return `<div class="card stack"><h3>${pair.labels[p]} feedback</h3>
 <div class="pair-columns"><label>Effort<select class="pair-input" id="pairEffort${p}">${["Easy","Good","Hard","Very Hard"].map(v=>`<option ${ex.effort===v?"selected":""}>${v}</option>`).join("")}</select></label>
 <label>Pain / discomfort<select class="pair-input" id="pairPain${p}">${["None","Mild","Moderate","Severe"].map(v=>`<option ${ex.pain===v?"selected":""}>${v}</option>`).join("")}</select></label></div>
 <label>Notes<textarea class="pair-input" id="pairNotes${p}" rows="2">${escape(ex.notes)}</textarea></label></div>`}).join("")}
 <div class="btn-row"><button class="btn outline" id="skipPair">Skip Remaining Pair</button><button class="btn green" id="completePair">Complete Both Exercises</button></div>`;
 document.querySelectorAll(".pair-input").forEach(el=>el.oninput=()=>capturePairInputs(pair));
 document.querySelectorAll(".pair-settings").forEach(b=>b.onclick=()=>{capturePairInputs(pair);stopTimer();openSettingsModal(pair.names[Number(b.dataset.p)])});
 document.querySelectorAll(".save-round").forEach(b=>b.onclick=()=>{
 capturePairInputs(pair);const round=Number(b.dataset.round);
 if(!pairRepsValid(pair,round)){toast("Enter reps for both exercises in this round");return}
 if(round<2){
 stopTimer();[0,1,2].forEach(r=>$(`#pairTimer${r}`).innerHTML="");
 $(`#pairTimer${round}`).innerHTML='<div id="timerArea"></div>';startTimer();
 }else{toast("Round 3 saved")}
 });
 $("#skipPair").onclick=()=>{capturePairInputs(pair);pair.indices.forEach(i=>{if(w.exercises[i].status!=="done")w.exercises[i].status="skipped"});advanceExercise()};
 $("#completePair").onclick=()=>{
 capturePairInputs(pair);
 if(!pairRepsValid(pair)){toast("Enter all three rounds for both exercises or skip");return}
 stopTimer();
 pair.indices.forEach(i=>{const ex=w.exercises[i];ex.status="done";ex.recommendation=recommendation(ex)});saveState();
 const review=p=>{if(p>=pair.indices.length){advanceExercise();return}openResultModal(w.exercises[pair.indices[p]],()=>review(p+1))};
 review(0);
 };
}