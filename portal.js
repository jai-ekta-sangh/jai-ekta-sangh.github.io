import { firebaseConfig } from './firebase-config.js?v=2';

const $ = id => document.getElementById(id);
const tabs = [...document.querySelectorAll('[data-auth-tab]')];
const connectionFields = [...document.querySelectorAll('[data-connection]')];
const authForms = {login:$('loginForm'),signup:$('signupForm'),reset:$('resetForm')};
let api, auth, db, currentUser=null, sessionEpoch=0;
let adminEnabled=false, resendAt=0;
const statusLabels = {Submitted:'प्राप्त', 'Under review':'समीक्षाधीन', 'Awaiting information':'जानकारी अपेक्षित', Completed:'पूर्ण', Closed:'बंद'};
const cfgComplete = Boolean(firebaseConfig && ['apiKey','authDomain','projectId','appId'].every(key =>
  typeof firebaseConfig[key] === 'string' && firebaseConfig[key].trim() !== '' && !firebaseConfig[key].includes('YOUR_')));

function notify(message, kind='info'){
  const notice=$('globalNotice');
  notice.textContent=message;
  notice.className='notice '+(kind==='error'?'error':kind==='success'?'success':'');
  notice.hidden=!message;
}
function setupNotice(message, error=false){
  $('setupNotice').textContent=message; $('setupNotice').className='notice'+(error?' error':'');
  $('setupNotice').hidden=!message;
}
function selectTab(which){
  for(const button of tabs){
    const active=button.dataset.authTab===which;
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',String(active));
  }
  for(const [mode,form] of Object.entries(authForms)) form.hidden=mode!==which;
  notify('');
}
tabs.forEach(button=>button.addEventListener('click',()=>selectTab(button.dataset.authTab)));
function showView(which){
  $('authView').hidden=which!=='auth';
  $('verifyView').hidden=which!=='verify';
  $('dashboardView').hidden=which!=='dashboard';
}
function clearPrivateUI(){
  adminEnabled=false;
  $('adminView').hidden=true;
  $('accountEmail').textContent=''; $('customerId').textContent='';
  $('verificationEmail').textContent='';
  $('applicationList').replaceChildren(); $('adminList').replaceChildren();
  $('applicationForm').reset();
}
function safeError(error, fallback='कार्य पूरा नहीं हो पाया। कृपया थोड़ी देर बाद प्रयास करें।'){
  const code=error?.code || '';
  if(code.includes('too-many-requests') || code.includes('resource-exhausted')) return 'अभी अधिक अनुरोध हैं। कृपया बाद में प्रयास करें।';
  if(code.includes('network') || code.includes('unavailable')) return 'इंटरनेट कनेक्शन जाँचें और फिर प्रयास करें।';
  if(code.includes('permission-denied')) return 'डेटाबेस अनुमति या ईमेल सत्यापन उपलब्ध नहीं है। संस्था से संपर्क करें।';
  if(code.includes('failed-precondition')) return 'डेटाबेस का आवश्यक इंडेक्स तैयार नहीं है। संस्था से संपर्क करें।';
  if(code.includes('operation-not-allowed')) return 'ईमेल लॉगिन सेवा अभी सक्रिय नहीं है। संस्था से संपर्क करें।';
  return fallback;
}
async function withButton(button,job, fallback){
  button.disabled=true;
  try{await job()}catch(error){notify(safeError(error,fallback),'error')}finally{button.disabled=false}
}
function put(parent,tag,content,className){
  const el=document.createElement(tag); el.textContent=String(content ?? '');
  if(className)el.className=className;
  parent.append(el); return el;
}
function formatDate(value){
  try{return value.toDate().toLocaleString('hi-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'})}
  catch{return 'तारीख उपलब्ध नहीं'}
}
function renderApplication(item, admin=false){
  const data=item.data();
  const card=document.createElement('article');card.className='application-card';
  put(card,'h3',data.subject+' · '+data.type);
  const cls=data.status==='Completed'?' completed':data.status==='Closed'?' closed':'';
  put(card,'span',statusLabels[data.status]||'स्थिति उपलब्ध नहीं','status'+cls);
  put(card,'p','आवेदन ID: '+item.id,'date');
  put(card,'p','जमा: '+formatDate(data.createdAt),'date');
  if(admin) put(card,'p','ग्राहक: '+data.customerEmail,'date');
  if(data.details)put(card,'p',data.details);
  if(data.publicNote)put(card,'p','संस्था की सूचना: '+data.publicNote);
  if(admin){
    const controls=document.createElement('div');controls.className='admin-update';
    const select=document.createElement('select');select.setAttribute('aria-label','आवेदन की स्थिति');
    for(const [key,label] of Object.entries(statusLabels)){
      const option=document.createElement('option');option.value=key;option.textContent=label;select.append(option);
    }
    select.value=statusLabels[data.status]?data.status:'Submitted';
    const note=document.createElement('textarea');note.rows=2;note.maxLength=500;note.value=data.publicNote||'';note.placeholder='आवेदक के लिए सामान्य सूचना (वैकल्पिक)';
    note.setAttribute('aria-label','आवेदक के लिए सामान्य सूचना');
    const save=document.createElement('button'); save.type='button';save.className='btn primary';save.textContent='स्थिति सहेजें';
    controls.append(select,note,save);card.append(controls);
    save.addEventListener('click',()=>withButton(save,async()=>{
      if(!currentUser?.emailVerified || !adminEnabled)throw Error('Not authorized');
      await api.updateDoc(api.doc(db,'applications',item.id),{
        status:select.value,publicNote:note.value.trim(),updatedAt:api.serverTimestamp()
      });
      notify('आवेदन की स्थिति अपडेट हुई।','success');
      await Promise.all([loadAdmin(sessionEpoch),loadApplications(sessionEpoch)]);
    },'स्थिति अपडेट नहीं हुई। अनुमति और इंटरनेट जाँचें।'));
  }
  return card;
}
async function loadApplications(epoch){
  const user=currentUser;
  if(!user?.emailVerified || epoch!==sessionEpoch)return;
  const list=$('applicationList');
  list.replaceChildren();put(list,'p','आवेदन लोड हो रहे हैं…','muted');
  try{
    const q=api.query(api.collection(db,'applications'),api.where('ownerUid','==',user.uid),api.orderBy('createdAt','desc'),api.limit(100));
    const snapshot=await api.getDocs(q);
    if(epoch!==sessionEpoch)return;
    list.replaceChildren();
    if(snapshot.empty)put(list,'p','अभी कोई आवेदन नहीं है।','muted');
    for(const item of snapshot.docs)list.append(renderApplication(item));
  }catch(err){
    if(epoch!==sessionEpoch)return;
    list.replaceChildren();put(list,'p',safeError(err,'आवेदन नहीं लोड हुए।'),'muted');
  }
}
async function loadAdmin(epoch){
  if(!adminEnabled||!currentUser?.emailVerified||epoch!==sessionEpoch)return;
  const list=$('adminList');list.replaceChildren();put(list,'p','आवेदन लोड हो रहे हैं…','muted');
  try{
    const q=api.query(api.collection(db,'applications'),api.orderBy('createdAt','desc'),api.limit(100));
    const snapshot=await api.getDocs(q);
    if(epoch!==sessionEpoch||!adminEnabled)return;
    list.replaceChildren();
    if(snapshot.empty)put(list,'p','अभी कोई आवेदन नहीं है।','muted');
    for(const item of snapshot.docs)list.append(renderApplication(item,true));
  }catch(err){
    if(epoch!==sessionEpoch)return;
    list.replaceChildren();put(list,'p',safeError(err,'आवेदन नहीं लोड हुए।'),'muted');
  }
}
async function openDashboard(user,epoch){
  try{
    await api.getIdToken(user,true);
    const profile=api.doc(db,'members',user.uid);
    const p=await api.getDoc(profile);
    if(!p.exists()){
      try{await api.setDoc(profile,{email:user.email,createdAt:api.serverTimestamp()});}
      catch(err){
        // A concurrent verified session may have created the profile first.
        const retry=await api.getDoc(profile);
        if(!retry.exists())throw err;
      }
    }
    if(epoch!==sessionEpoch)return;
    $('accountEmail').textContent=user.email;
    $('customerId').textContent='JES-'+user.uid;
    showView('dashboard');
    // Admin eligibility comes from server-protected Firestore documents, never a client flag.
    try{
      const role=await api.getDoc(api.doc(db,'admins',user.uid));
      if(epoch!==sessionEpoch)return;
      adminEnabled=role.exists()&&role.data().enabled===true;
      $('adminView').hidden=!adminEnabled;
    }catch{adminEnabled=false;$('adminView').hidden=true}
    await Promise.all([loadApplications(epoch),loadAdmin(epoch)]);
  }catch(err){
    if(epoch!==sessionEpoch)return;
    clearPrivateUI();showView('auth');
    currentUser=null;
    try{await api.signOut(auth)}catch{/* Private view remains cleared. */}
    notify(safeError(err,'खाते का डेटाबेस तैयार नहीं है। संस्था से संपर्क करें।'),'error');
  }
}
async function handleAuthChanged(user){
  const epoch=++sessionEpoch;
  clearPrivateUI();currentUser=user;
  if(!user){
    showView('auth');
    return;
  }
  if(!user.emailVerified){
    $('verificationEmail').textContent=user.email||'';
    showView('verify');
    return;
  }
  await openDashboard(user,epoch);
}
function formData(event){
  event.preventDefault();return new FormData(event.currentTarget);
}
$('loginForm').addEventListener('submit',event=>{
  event.preventDefault();
  if(!auth)return;
  const data=new FormData(event.currentTarget), form=event.currentTarget;
  withButton(form.querySelector('button[type=submit]'),async()=>{
    notify('');
    await api.signInWithEmailAndPassword(auth,String(data.get('email')).trim(),String(data.get('password')));
    form.reset();
  },'Login नहीं हुआ। ईमेल और पासवर्ड जाँचें।');
});
$('signupForm').addEventListener('submit',event=>{
  event.preventDefault();if(!auth)return;
  const data=new FormData(event.currentTarget),form=event.currentTarget;
  if(String(data.get('password')).length<12||data.get('password')!==data.get('confirm')){
    notify('12 अक्षर या अधिक का समान पासवर्ड दोनों जगह लिखें।','error');return;
  }
  if(!data.has('consent')){notify('वयस्क संपर्क या अभिभावक की पुष्टि आवश्यक है।','error');return}
  withButton(form.querySelector('button[type=submit]'),async()=>{
    notify('');
    const credential=await api.createUserWithEmailAndPassword(auth,String(data.get('email')).trim(),String(data.get('password')));
    form.reset();
    try{
      await api.sendEmailVerification(credential.user);
      resendAt=Date.now()+60000;
      notify('सत्यापन लिंक आपके ईमेल पर भेजा गया।','success');
    }catch(err){
      notify(safeError(err,'खाता बन गया, पर सत्यापन ईमेल नहीं गया। दोबारा भेजें।'),'error');
    }
  },'खाता नहीं बन पाया। यदि खाता पहले मौजूद है तो Login या पासवर्ड रीसेट आज़माएँ।');
});
$('resetForm').addEventListener('submit',event=>{
  event.preventDefault();if(!auth)return;
  const form=event.currentTarget, data=new FormData(form);
  withButton(form.querySelector('button[type=submit]'),async()=>{
    // Avoid revealing whether an email address has an account.
    try{await api.sendPasswordResetEmail(auth,String(data.get('email')).trim())}
    catch(err){if(!String(err?.code).includes('user-not-found'))throw err}
    notify('यदि इस ईमेल का खाता मौजूद है, तो रीसेट लिंक भेजने का अनुरोध पूरा हुआ।','success');
    form.reset();
  },'पासवर्ड रीसेट अनुरोध पूरा नहीं हुआ।');
});
$('resendButton').addEventListener('click',()=>withButton($('resendButton'),async()=>{
  if(!currentUser || !auth)return;
  if(Date.now()<resendAt){notify('कृपया फिर से ईमेल भेजने से पहले एक मिनट प्रतीक्षा करें।');return}
  await api.sendEmailVerification(currentUser);resendAt=Date.now()+60000;
  notify('सत्यापन ईमेल दोबारा भेजा गया।','success');
}));
$('verifiedButton').addEventListener('click',()=>withButton($('verifiedButton'),async()=>{
  if(!auth?.currentUser)return;
  await api.reload(auth.currentUser);
  if(!auth.currentUser || !auth.currentUser.emailVerified){notify('सत्यापन अभी पूरा नहीं हुआ। अपने ईमेल में लिंक खोलें।','error');return}
  notify('ईमेल सत्यापित है।','success');await handleAuthChanged(auth.currentUser);
}));
async function logout(){
  if(!auth)return;
  // Clear private DOM promptly even if sign-out fails.
  clearPrivateUI();currentUser=null;++sessionEpoch;showView('auth');
  try{
    await api.signOut(auth);selectTab('login');notify('Logout सफल हुआ।','success');
  }catch(err){notify(safeError(err,'Logout पूरा नहीं हुआ। ब्राउज़र टैब बंद करें।'),'error')}
}
$('verifyLogout').addEventListener('click',logout);
$('logoutButton').addEventListener('click',logout);
$('copyId').addEventListener('click',async()=>{
  if(!currentUser?.emailVerified)return;
  try{await navigator.clipboard.writeText($('customerId').textContent);notify('Customer ID कॉपी हुई।','success')}
  catch{notify('Customer ID को चुनकर कॉपी करें।')}
});
$('applicationForm').addEventListener('submit',event=>{
  const data=formData(event),form=event.currentTarget;
  if(!currentUser?.emailVerified||!auth)return;
  const user=currentUser, epoch=sessionEpoch;
  withButton(form.querySelector('button[type=submit]'),async()=>{
    await api.addDoc(api.collection(db,'applications'),{
      ownerUid:user.uid,customerEmail:user.email,type:String(data.get('type')),subject:String(data.get('subject')),
      details:String(data.get('details')||'').trim(),status:'Submitted',publicNote:'',
      createdAt:api.serverTimestamp(),updatedAt:api.serverTimestamp()
    });
    if(epoch!==sessionEpoch)return;
    form.reset();notify('आवेदन प्राप्त हुआ। स्थिति मेरे आवेदन में देखें।','success');
    await loadApplications(epoch);if(adminEnabled)await loadAdmin(epoch);
  },'आवेदन जमा नहीं हुआ।');
});
$('refreshApplications').addEventListener('click',()=>loadApplications(sessionEpoch));
$('refreshAdmin').addEventListener('click',()=>loadAdmin(sessionEpoch));

async function start(){
  if(!cfgComplete){
    setupNotice('पोर्टल की फाइल तैयार है। Firebase परियोजना और सुरक्षित नियम सक्रिय होने तक खाता निर्माण, Login और आवेदन बंद हैं।');
    return;
  }
  try{
    const base='https://www.gstatic.com/firebasejs/13.5.1/';
    const [appSdk,authSdk,dbSdk]=await Promise.all([
      import(base+'firebase-app.js'),import(base+'firebase-auth.js'),import(base+'firebase-firestore.js')
    ]);
    api={...authSdk,...dbSdk};
    const app=appSdk.initializeApp(firebaseConfig);
    auth=authSdk.getAuth(app);db=dbSdk.getFirestore(app);
    auth.languageCode='hi';
    await authSdk.setPersistence(auth,authSdk.browserSessionPersistence);
    connectionFields.forEach(field=>field.disabled=false);
    setupNotice('');
    authSdk.onAuthStateChanged(auth,handleAuthChanged,err=>notify(safeError(err,'Login सेवा उपलब्ध नहीं है।'),'error'));
  }catch(err){
    connectionFields.forEach(field=>field.disabled=true);
    setupNotice(safeError(err,'Firebase से कनेक्शन नहीं बना। संस्था से संपर्क करें।'),true);
  }
}
start();
