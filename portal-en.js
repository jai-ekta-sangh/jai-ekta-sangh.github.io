import { firebaseConfig } from './firebase-config.js?v=2';

const $ = id => document.getElementById(id);
const tabs = [...document.querySelectorAll('[data-auth-tab]')];
const connectionFields = [...document.querySelectorAll('[data-connection]')];
const authForms = {login:$('loginForm'),signup:$('signupForm'),reset:$('resetForm')};
let api, auth, db, currentUser=null, sessionEpoch=0;
let adminEnabled=false, resendAt=0;
const statusLabels = {Submitted:'Submitted', 'Under review':'Under review', 'Awaiting information':'Awaiting information', Completed:'Completed', Closed:'Closed'};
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
function safeError(error, fallback='The action could not be completed. Please try again later.'){
  const code=error?.code || '';
  if(code.includes('too-many-requests') || code.includes('resource-exhausted')) return 'Too many requests. Please try again later.';
  if(code.includes('network') || code.includes('unavailable')) return 'Check your internet connection and try again.';
  if(code.includes('permission-denied')) return 'Database permission or email verification is unavailable. Contact the organisation.';
  if(code.includes('failed-precondition')) return 'A required database index is not ready. Contact the organisation.';
  if(code.includes('operation-not-allowed')) return 'Email login is not active yet. Contact the organisation.';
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
  try{return value.toDate().toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'})}
  catch{return 'Date unavailable'}
}
const categoryLabels = new Map([["सेवा आवेदन", "Service application"], ["सदस्यता", "Membership"], ["शिकायत / सुझाव", "Complaint / suggestion"], ["शिक्षा", "Education"], ["जरूरतमंद सहायता", "Support for people in need"], ["समाज सेवा", "Social service"], ["महिला सशक्तिकरण", "Women's empowerment"], ["स्वास्थ्य", "Health"], ["रोजगार एवं कौशल", "Employment and skills"], ["दिव्यांग सहायता", "Disability support"], ["पर्यावरण", "Environment"], ["शिकायत एवं सुझाव", "Complaints and suggestions"], ["अन्य जानकारी", "Other information"]]);
function categoryLabel(value){return categoryLabels.get(value) ?? value;}
function renderApplication(item, admin=false){
  const data=item.data();
  const card=document.createElement('article');card.className='application-card';
  put(card,'h3',categoryLabel(data.subject)+' · '+categoryLabel(data.type));
  const cls=data.status==='Completed'?' completed':data.status==='Closed'?' closed':'';
  put(card,'span',statusLabels[data.status]||'Status unavailable','status'+cls);
  put(card,'p','Application ID: '+item.id,'date');
  put(card,'p','Submitted: '+formatDate(data.createdAt),'date');
  if(admin) put(card,'p','Customer: '+data.customerEmail,'date');
  if(data.details)put(card,'p',data.details);
  if(data.publicNote)put(card,'p','Organisation notice: '+data.publicNote);
  if(admin){
    const controls=document.createElement('div');controls.className='admin-update';
    const select=document.createElement('select');select.setAttribute('aria-label','Application status');
    for(const [key,label] of Object.entries(statusLabels)){
      const option=document.createElement('option');option.value=key;option.textContent=label;select.append(option);
    }
    select.value=statusLabels[data.status]?data.status:'Submitted';
    const note=document.createElement('textarea');note.rows=2;note.maxLength=500;note.value=data.publicNote||'';note.placeholder='General notice for applicant (optional)';
    note.setAttribute('aria-label','General notice for applicant');
    const save=document.createElement('button'); save.type='button';save.className='btn primary';save.textContent='Save status';
    controls.append(select,note,save);card.append(controls);
    save.addEventListener('click',()=>withButton(save,async()=>{
      if(!currentUser?.emailVerified || !adminEnabled)throw Error('Not authorized');
      await api.updateDoc(api.doc(db,'applications',item.id),{
        status:select.value,publicNote:note.value.trim(),updatedAt:api.serverTimestamp()
      });
      notify('Application status updated.','success');
      await Promise.all([loadAdmin(sessionEpoch),loadApplications(sessionEpoch)]);
    },'Status was not updated. Check permission and internet connection.'));
  }
  return card;
}
async function loadApplications(epoch){
  const user=currentUser;
  if(!user?.emailVerified || epoch!==sessionEpoch)return;
  const list=$('applicationList');
  list.replaceChildren();put(list,'p','Loading applications…','muted');
  try{
    const q=api.query(api.collection(db,'applications'),api.where('ownerUid','==',user.uid),api.orderBy('createdAt','desc'),api.limit(100));
    const snapshot=await api.getDocs(q);
    if(epoch!==sessionEpoch)return;
    list.replaceChildren();
    if(snapshot.empty)put(list,'p','No applications yet.','muted');
    for(const item of snapshot.docs)list.append(renderApplication(item));
  }catch(err){
    if(epoch!==sessionEpoch)return;
    list.replaceChildren();put(list,'p',safeError(err,'Applications could not be loaded.'),'muted');
  }
}
async function loadAdmin(epoch){
  if(!adminEnabled||!currentUser?.emailVerified||epoch!==sessionEpoch)return;
  const list=$('adminList');list.replaceChildren();put(list,'p','Loading applications…','muted');
  try{
    const q=api.query(api.collection(db,'applications'),api.orderBy('createdAt','desc'),api.limit(100));
    const snapshot=await api.getDocs(q);
    if(epoch!==sessionEpoch||!adminEnabled)return;
    list.replaceChildren();
    if(snapshot.empty)put(list,'p','No applications yet.','muted');
    for(const item of snapshot.docs)list.append(renderApplication(item,true));
  }catch(err){
    if(epoch!==sessionEpoch)return;
    list.replaceChildren();put(list,'p',safeError(err,'Applications could not be loaded.'),'muted');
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
    notify(safeError(err,'The account database is not ready. Contact the organisation.'),'error');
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
  },'Login failed. Check email and password.');
});
$('signupForm').addEventListener('submit',event=>{
  event.preventDefault();if(!auth)return;
  const data=new FormData(event.currentTarget),form=event.currentTarget;
  if(String(data.get('password')).length<12||data.get('password')!==data.get('confirm')){
    notify('Enter the same password of 12 or more characters in both fields.','error');return;
  }
  if(!data.has('consent')){notify('Confirmation of adult contact or guardian status is required.','error');return}
  withButton(form.querySelector('button[type=submit]'),async()=>{
    notify('');
    const credential=await api.createUserWithEmailAndPassword(auth,String(data.get('email')).trim(),String(data.get('password')));
    form.reset();
    try{
      await api.sendEmailVerification(credential.user);
      resendAt=Date.now()+60000;
      notify('A verification link was sent to your email.','success');
    }catch(err){
      notify(safeError(err,'Account created, but the verification email was not sent. Try resending.'),'error');
    }
  },'Could not create account. If an account already exists, try login or password reset.');
});
$('resetForm').addEventListener('submit',event=>{
  event.preventDefault();if(!auth)return;
  const form=event.currentTarget, data=new FormData(form);
  withButton(form.querySelector('button[type=submit]'),async()=>{
    // Avoid revealing whether an email address has an account.
    try{await api.sendPasswordResetEmail(auth,String(data.get('email')).trim())}
    catch(err){if(!String(err?.code).includes('user-not-found'))throw err}
    notify('If an account exists for this email, the reset link request has been processed.','success');
    form.reset();
  },'Could not complete the password reset request.');
});
$('resendButton').addEventListener('click',()=>withButton($('resendButton'),async()=>{
  if(!currentUser || !auth)return;
  if(Date.now()<resendAt){notify('Please wait one minute before resending email.');return}
  await api.sendEmailVerification(currentUser);resendAt=Date.now()+60000;
  notify('Verification email resent.','success');
}));
$('verifiedButton').addEventListener('click',()=>withButton($('verifiedButton'),async()=>{
  if(!auth?.currentUser)return;
  await api.reload(auth.currentUser);
  if(!auth.currentUser || !auth.currentUser.emailVerified){notify('Verification is not complete. Open the link in your email.','error');return}
  notify('Email verified.','success');await handleAuthChanged(auth.currentUser);
}));
async function logout(){
  if(!auth)return;
  // Clear private DOM promptly even if sign-out fails.
  clearPrivateUI();currentUser=null;++sessionEpoch;showView('auth');
  try{
    await api.signOut(auth);selectTab('login');notify('Logged out successfully.','success');
  }catch(err){notify(safeError(err,'Logout failed. Close the browser tab.'),'error')}
}
$('verifyLogout').addEventListener('click',logout);
$('logoutButton').addEventListener('click',logout);
$('copyId').addEventListener('click',async()=>{
  if(!currentUser?.emailVerified)return;
  try{await navigator.clipboard.writeText($('customerId').textContent);notify('Customer ID copied.','success')}
  catch{notify('Select the Customer ID to copy it.')}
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
    form.reset();notify('Application received. View status in My applications.','success');
    await loadApplications(epoch);if(adminEnabled)await loadAdmin(epoch);
  },'Application was not submitted.');
});
$('refreshApplications').addEventListener('click',()=>loadApplications(sessionEpoch));
$('refreshAdmin').addEventListener('click',()=>loadAdmin(sessionEpoch));

async function start(){
  if(!cfgComplete){
    setupNotice('The portal file is ready. Registration, login and applications are disabled until the Firebase project and secure rules are active.');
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
    auth.languageCode='en';
    await authSdk.setPersistence(auth,authSdk.browserSessionPersistence);
    connectionFields.forEach(field=>field.disabled=false);
    setupNotice('');
    authSdk.onAuthStateChanged(auth,handleAuthChanged,err=>notify(safeError(err,'Login service is unavailable.'),'error'));
  }catch(err){
    connectionFields.forEach(field=>field.disabled=true);
    setupNotice(safeError(err,'Could not connect to Firebase. Contact the organisation.'),true);
  }
}
start();
