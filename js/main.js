// Trial registration and contact links
const modal=document.querySelector('#signup-modal'),openButtons=document.querySelectorAll('.js-open-form'),closeButton=document.querySelector('.modal-close'),stickySignup=document.querySelector('#sticky-signup'),modalHead=document.querySelector('.modal-head'),successPanel=document.querySelector('#success-panel'),successClose=document.querySelector('.success-close');let lastFocus=null;const openModal=()=>{if(!modal)return;lastFocus=document.activeElement;modal.classList.remove('is-success');if(formStatus){formStatus.className='form-status';formStatus.textContent=''}modal.showModal();document.body.classList.add('modal-open');setTimeout(()=>document.querySelector('#child-name')?.focus(),80);[120,350,800].forEach(ms=>setTimeout(()=>window.syncAutofilledPhone?.(),ms))};const closeModal=()=>{if(!modal)return;modal.close();document.body.classList.remove('modal-open');lastFocus?.focus?.()};openButtons.forEach(btn=>btn.addEventListener('click',e=>{e.preventDefault();openModal()}));closeButton?.addEventListener('click',closeModal);successClose?.addEventListener('click',closeModal);modal?.addEventListener('click',e=>{if(e.target===modal)closeModal()});modal?.addEventListener('close',()=>document.body.classList.remove('modal-open'));const finalCta=document.querySelector('#contact');const toggleSticky=()=>{if(!stickySignup)return;const passedHero=scrollY>Math.min(innerHeight*.65,520);const r=finalCta?.getBoundingClientRect();const finalCtaVisible=!!r&&r.top<innerHeight*.82&&r.bottom>0;stickySignup.classList.toggle('show',passedHero&&!finalCtaVisible)};addEventListener('scroll',toggleSticky,{passive:true});addEventListener('resize',toggleSticky);toggleSticky();
    const form=document.querySelector('#trial-form'),formStatus=document.querySelector('#form-status'),formSubmit=document.querySelector('#trial-submit'),phoneInput=document.querySelector('#phone'),phoneError=document.querySelector('#phone-error'),consentInput=document.querySelector('#consent'),consentError=document.querySelector('#consent-error');
    const childName=document.querySelector('#child-name'),childAge=document.querySelector('#child-age'),parentName=document.querySelector('#parent-name');
    const childNameError=document.querySelector('#child-name-error'),childAgeError=document.querySelector('#child-age-error'),parentNameError=document.querySelector('#parent-name-error');
    const normalizePhone=value=>{let digits=(value||'').replace(/\D/g,'');if(digits.startsWith('380'))digits=digits.slice(3);else if(digits.startsWith('0'))digits=digits.slice(1);return digits};
    const validUaPhone=value=>/^\d{9}$/.test(normalizePhone(value));
    const formatUaPhone=value=>{let d=(value||'').replace(/\D/g,'');if(d.startsWith('380'))d=d.slice(3);else if(d.startsWith('0'))d=d.slice(1);d=d.slice(0,9);if(!d)return '';let out='+380 '+d.slice(0,2);if(d.length>2)out+=' '+d.slice(2,5);if(d.length>5)out+=' '+d.slice(5,7);if(d.length>7)out+=' '+d.slice(7,9);return out};
    const clearErr=(field,err)=>{field&&field.classList.remove('invalid');if(err)err.textContent=''};
    const showErr=(field,err,msg)=>{field&&field.classList.add('invalid');if(err)err.textContent=msg};
    const goTo=field=>{if(!field)return;field.scrollIntoView({behavior:'smooth',block:'center'});setTimeout(()=>field.focus({preventScroll:true}),280)};
    const setPhoneState=(show=false)=>{if(!phoneInput)return false;const ok=validUaPhone(phoneInput.value),has=phoneInput.value.trim().length>0;if(has&&ok)phoneInput.value=formatUaPhone(phoneInput.value);phoneInput.classList.toggle('invalid',show&&!ok);phoneError.textContent=show&&!ok?(has?'Перевірте номер. Наприклад: +380 67 123 45 67.':'Вкажіть номер телефону.') : '';return ok};
    window.syncAutofilledPhone=()=>{if(!phoneInput||!phoneInput.value)return;if(validUaPhone(phoneInput.value))phoneInput.value=formatUaPhone(phoneInput.value);setPhoneState(false)};
    [childName,parentName].forEach((field,i)=>field&&field.addEventListener('input',()=>clearErr(field,i===0?childNameError:parentNameError)));
    if(childAge)childAge.addEventListener('input',()=>clearErr(childAge,childAgeError));
    if(consentInput)consentInput.addEventListener('change',()=>{consentError.textContent='';const c=consentInput.closest('.consent');if(c)c.classList.remove('invalid')});
    if(phoneInput){phoneInput.addEventListener('input',()=>{phoneInput.value=formatUaPhone(phoneInput.value);clearErr(phoneInput,phoneError)});['change','blur'].forEach(t=>phoneInput.addEventListener(t,()=>{window.syncAutofilledPhone();setPhoneState(t==='blur')}));phoneInput.addEventListener('focus',()=>setTimeout(()=>window.syncAutofilledPhone(),120));window.addEventListener('pageshow',()=>setTimeout(()=>window.syncAutofilledPhone(),150));document.addEventListener('visibilitychange',()=>{if(!document.hidden)setTimeout(()=>window.syncAutofilledPhone(),150)})}
    const CRM_INTAKE_URL='https://aerokids-crm-api.onrender.com/public/intake/aerokids';
    let submitState={fingerprint:'',crm:false,email:false};
    if(form)form.addEventListener('submit',async e=>{e.preventDefault();formStatus.className='form-status';formStatus.textContent='';clearErr(childName,childNameError);clearErr(childAge,childAgeError);clearErr(parentName,parentNameError);clearErr(phoneInput,phoneError);const cc=consentInput.closest('.consent');if(cc)cc.classList.remove('invalid');consentError.textContent='';const age=Number(childAge.value);if(!childName.value.trim()){showErr(childName,childNameError,'Вкажіть ім’я дитини.');goTo(childName);return}if(!childAge.value){showErr(childAge,childAgeError,'Вкажіть вік дитини.');goTo(childAge);return}if(!Number.isFinite(age)||age<5||age>18){showErr(childAge,childAgeError,'Вкажіть коректний вік від 5 до 18 років.');goTo(childAge);return}if(!parentName.value.trim()){showErr(parentName,parentNameError,'Вкажіть ім’я мами або тата.');goTo(parentName);return}window.syncAutofilledPhone&&window.syncAutofilledPhone();if(!setPhoneState(true)){goTo(phoneInput);return}if(!consentInput.checked){if(cc)cc.classList.add('invalid');consentError.textContent='Потрібно погодитися з обробкою даних, щоб надіслати заявку.';goTo(consentInput);return}phoneInput.value=formatUaPhone(phoneInput.value);const emailData=new FormData(form),childParts=childName.value.trim().split(/\s+/),childFirstName=childParts.shift()||'',childLastName=childParts.length?childParts.join(' '):null;const crmPayload={child_first_name:childFirstName,child_last_name:childLastName,child_age:age,contact_name:parentName.value.trim(),phone:phoneInput.value,comment:String(emailData.get('Коментар')||'').trim()||null,source:'website',website:String(emailData.get('_gotcha')||'').trim()||null};const fingerprint=JSON.stringify(crmPayload);if(submitState.fingerprint!==fingerprint)submitState={fingerprint,crm:false,email:false};formSubmit.disabled=true;formSubmit.textContent='Надсилаємо…';try{const crmPromise=submitState.crm?Promise.resolve(null):fetch(CRM_INTAKE_URL,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify(crmPayload)});const emailPromise=submitState.email?Promise.resolve(null):fetch(form.action,{method:'POST',body:emailData,headers:{Accept:'application/json'}});const [crmResult,emailResult]=await Promise.allSettled([crmPromise,emailPromise]);if(submitState.crm||(crmResult.status==='fulfilled'&&crmResult.value?.ok))submitState.crm=true;if(submitState.email||(emailResult.status==='fulfilled'&&emailResult.value?.ok))submitState.email=true;if(submitState.crm&&submitState.email){form.reset();submitState={fingerprint:'',crm:false,email:false};formStatus.className='form-status';formStatus.textContent='';modal.classList.add('is-success');const card=modal.querySelector('.modal-card');if(card)card.scrollTo({top:0,behavior:'smooth'});setTimeout(()=>successClose?.focus({preventScroll:true}),250)}else{formStatus.className='form-status err';formStatus.textContent='Не вдалося завершити відправку. Спробуйте ще раз — уже успішно надіслані дані не дублюватимуться.'}}catch(err){formStatus.className='form-status err';formStatus.textContent='Немає з’єднання. Перевірте інтернет і спробуйте ще раз.'}finally{formSubmit.disabled=false;formSubmit.textContent='Записати дитину на пробне'}});
    const successInstagram=document.querySelector('#success-instagram'),successCopyNote=document.querySelector('#success-copy-note');
    if(successInstagram){successInstagram.addEventListener('click',async()=>{const handle='@aerokids.if';try{await navigator.clipboard?.writeText(handle);if(successCopyNote)successCopyNote.textContent='Логін скопійовано: '+handle}catch(e){}const started=Date.now();window.location.href='instagram://user?username=aerokids.if';setTimeout(()=>{if(document.visibilityState==='visible'&&Date.now()-started<2500){window.location.href='https://www.instagram.com/aerokids.if/'}},900)})}
    const IG_HANDLE='aerokids.if';
    const direct=`https://ig.me/m/${IG_HANDLE}`;
    document.querySelectorAll('.ig-link').forEach(a=>{a.href=direct;a.target='_blank';a.rel='noopener'});
    document.querySelectorAll('.ig-profile').forEach(a=>{a.href=`https://www.instagram.com/${IG_HANDLE}/`;a.target='_self';a.removeAttribute('rel')});

// Course progress, FAQ and form accessibility
const course=document.querySelector('.path'),steps=[...course.querySelectorAll('.step')],limits=matchMedia('(prefers-reduced-motion:reduce)');
function route(){
 const r=course.getBoundingClientRect(),last=steps.at(-1).offsetTop;
 const x=limits.matches?last:Math.min(last,Math.max(0,innerHeight*.77-r.top));
 course.style.setProperty('--len',last+'px');course.style.setProperty('--progress',x/last);
 steps.forEach(step=>step.classList.toggle('on',step.offsetTop<=x+1));
}
let pending=false;function refresh(){if(!pending){pending=true;requestAnimationFrame(()=>{pending=false;route()})}}
addEventListener('scroll',refresh,{passive:true});new ResizeObserver(refresh).observe(course);document.fonts.ready.then(refresh);limits.addEventListener('change',refresh);refresh();
document.querySelectorAll('.answers details').forEach(d=>d.addEventListener('toggle',()=>{if(d.open)document.querySelectorAll('.answers details[open]').forEach(o=>{if(o!==d)o.open=false})}));

document.querySelectorAll('.field').forEach(e=>{const input=e.querySelector('input,textarea'),error=e.querySelector('.field-error');if(input&&error&&!input.hasAttribute('aria-describedby'))input.setAttribute('aria-describedby',error.id)});
document.querySelector('#consent').setAttribute('aria-describedby','consent-error');

// FPV assembly and scroll illustrations
(()=>{
'use strict';
const canvas=document.querySelector('#drawing'), tau=Math.PI*2, {sin,cos,abs,min,max,PI}=Math;
let c, ox,oy,S,C,D,F,G, mobile=false, ink='#d9f0ee', edge='#93bcba', dim='#406b6e', cyan='#17f2ed', amber='#ffa562', base='#0b1f22', dark='#0b1f22', steel='#143539', med='#214245', white='#f4ffff';
const clamp=q=>min(1,max(0,q)),smooth=q=>(q=clamp(q),q*q*(3-2*q)), ease=(t,a,b)=>smooth((t-a)/(b-a)), mix=(a,b,t)=>a+(b-a)*t, seq=(n,f)=>Array.from({length:n},(_,i)=>f(i)), arc=(n,f,lo=0,hi=tau)=>seq(n+1,i=>f(lo+(hi-lo)*i/n));
function view(x,y,s,yaw,pitch){ox=x;oy=y;S=s;C=cos(yaw);D=sin(yaw);F=sin(pitch);G=cos(pitch)}
function P(x,y,z){return [ox+S*(C*x-D*y),oy-S*((D*x+C*y)*F+G*z)]}
const map3=arr=>arr.map(p=>P(...p));
function path(a,stroke=ink,w=1,fill=null,close=false){
 c.beginPath();for(let i=0;i<a.length;i++) c.lineTo(...a[i]);if(close)c.closePath();
 if(fill){c.fillStyle=fill;c.fill()}if(stroke&&w){c.strokeStyle=stroke;c.lineWidth=w;c.stroke()}
}
const line=(a,b,col,w)=>path([a,b],col,w), tri=(a,col=steel,st=ink,w=1)=>path(map3(a),st,w,col,true),ln=(a,b,col,w)=>line(P(...a),P(...b),col,w);
function el(x,y,rx,ry,fill=null,stroke=ink,w=1,rot=0,a=0,b=tau){
 c.beginPath();c.ellipse(x,y,rx,ry,rot,a,b);if(fill){c.fillStyle=fill;c.fill()}if(stroke&&w){c.strokeStyle=stroke;c.lineWidth=w;c.stroke()}
}
function dot(p,r,col=cyan,st=null,w=1){el(...p,r,r,col,st,w)}
function oval(x,y,z,r,col=dark,st=ink,w=1){el(...P(x,y,z),r*S,r*S*F,col,st,w)}
function alpha(a,fn){if(a<=.001)return;c.save();c.globalAlpha*=a;fn();c.restore()}
function dash(arr,fn){c.setLineDash(arr);fn();c.setLineDash([])}
function label(s,x,y,col=ink,size=13,align='left',bold=400){c.fillStyle=col;c.font=bold+' '+size+'px Mono,monospace';c.textAlign=align;c.textBaseline='middle';c.fillText(s,x,y)}
function box(x,y,z,w,h,d,color=steel,st=ink,sw=.95){
 const a=x-w/2,b=x+w/2,i=y-h/2,j=y+h/2,k=z+d;
 for(let u of [C>=0?i:j])tri([[a,u,z],[b,u,z],[b,u,k],[a,u,k]],dark,st,sw);
 for(let u of [D>=0?a:b])tri([[u,i,z],[u,j,z],[u,j,k],[u,i,k]],base,st,sw);
 tri([[a,i,k],[b,i,k],[b,j,k],[a,j,k]],color,st,sw)
}
function cyl(x,y,z,r,h,color=steel,st=ink,w=1,side=base){
 const [u,v]=P(x,y,z),t=r*S,q=t*F,H=h*G*S;
 c.beginPath();c.ellipse(u,v,t,q,0,0,PI);c.lineTo(u-t,v-H);c.lineTo(u+t,v-H);c.closePath();c.fillStyle=side;c.fill();c.lineWidth=w;c.strokeStyle=st;c.stroke();
 el(u,v-H,t,q,color,st,w)
}
function cross(p,r,col=dim){let [x,y]=p;line([x-r,y],[x+r,y],col,.8);line([x,y-r],[x,y+r],col,.8)}
function bolt(x,y,z,r=2.5){cyl(x,y,z,r,.85,med,edge,.8);oval(x,y,z+.9,r*.53,dark,ink,.6);ln([x-r*.6,y,z+1],[x+r*.6,y,z+1],ink,.65)}
function motor(x,y,z,rot=0){
 cyl(x,y,z,10,2.4,base,ink,1);cyl(x,y,z+2.4,11.4,10,steel,ink,1.15);
 oval(x,y,z+4,11.4,null,edge,.65);oval(x,y,z+11,11.4,null,edge,.6);
 for(let j=0;j<9;j++){
 let a=PI*j/9+.08,u=x-11.4*cos(a)*C-11.4*sin(a)*D,v=y+11.4*cos(a)*D-11.4*sin(a)*C;
 ln([u,v,z+5],[u,v,z+10],dim,.65)
 }
 oval(x,y,z+12.6,9.5,dark,edge,.8);
 for(let j=0;j<12;j++){
 let a=j*tau/12+rot;for(let v of [-.07,.07])ln([x+5*cos(a+v),y+5*sin(a+v),z+13],[x+9*cos(a+v),y+9*sin(a+v),z+13],amber,1.05)
 }
 cyl(x,y,z+13,4.8,2.2,med,ink,.8);cyl(x,y,z+15.2,1.65,6,ink,ink,.8,med)
}
function prop(x,y,z,a,spin){
 if(spin>0){alpha(spin*.53,()=>{oval(x,y,z,54,'#416d7050',cyan,.8);for(let j=0;j<3;j++){let q=a+j*tau/3;path(map3(arc(24,v=>[x+51*cos(v),y+51*sin(v),z],q-.84,q)),ink,.88)}})}
 for(let k=0;k<3;k++){
 let ang=a+k*tau/3;
 const T=(u,v,w)=>[x+u*cos(ang)-v*sin(ang),y+u*sin(ang)+v*cos(ang),z+w];
 let spine=(q,side)=>T(4+49*q,-5*sin(q*PI)+10*q*q+side*(3+6*sin(PI*q)**.72-2*q),side*2.5*(1-q));
 alpha(1-.7*spin,()=>{
 tri([...seq(17,i=>spine(i/16,-1)),...seq(17,i=>spine(1-i/16,1))],'#214245',ink,1.12);
 path(map3(seq(15,i=>spine(i/14,.45))),edge,.65);
 for(let j=2;j<14;j++)ln(spine(j/15,-.86),spine(j/15,.2),dim,.48);
 })
 }
 cyl(x,y,z-1,5.8,3.7,steel,ink,.9);bolt(x,y,z+2.7,2.4)
}
function guard(x,y,front){
 const a=front?0:PI,b=a+PI;
 const curve=(r,z)=>arc(48,t=>{let [u,v]=P(x,y,z);return [u+S*r*cos(t),v+F*S*r*sin(t)]},a,b);
 const wall=(r,col)=>path([...curve(r,-9),...curve(r,9).reverse()],ink,1.08,col,true);
 wall(front?63:60,front?'#0e292c':'#0e292c');
 for(let j of [-7,6.5])path(curve(front?63:60,j),edge,.6);
 for(let j=1;j<55;j++){
 let t=a+j*PI/55,r=front?63:60;
 let pt=z=>[P(x,y,z)[0]+S*r*cos(t),P(x,y,z)[1]+S*F*r*sin(t)];
 line(pt(-6.5),pt(6),j%11===0?edge:'#406b6e',j%11===0?.8:.42)
 }
 path([...curve(63,9),...curve(60,9).reverse()],ink,1.05,med,true);
 path(curve(front?60:63,-9),edge,.75);
}
function supports(x,y){
 for(let k=0;k<3;k++){let a=k*tau/3+.4;
 const T=(d,l)=>[x+d*cos(a)-l*sin(a),y+d*sin(a)+l*cos(a),-8];
 tri([T(6,-3),T(61,-1.8),T(61,1.8),T(6,3)],steel,edge,.9)}
 cyl(x,y,-10,13,2,base,ink,.8);oval(x,y,-8,10,dark,edge,.8)
}
function pcb(z){
 const pt=(u,v,h=0)=>[(u+v)*.7071,(v-u)*.7071,z+h];
 let poly=[[-28,-37],[28,-37],[37,-28],[37,28],[28,37],[-28,37],[-37,28],[-37,-28]];
 let layer=h=>poly.map(a=>pt(...a,h));
 tri(layer(-3),base,ink,1.1);tri(layer(0),'#143539',ink,1.2);
 for(let i=0;i<8;i++)ln(layer(-3)[i],layer(0)[i],edge,.8);
 for(let side of [-1,1]){
 for(let i=-4;i<=4;i++){
 let y=i*5.35;
 path(map3([pt(side*32,y),pt(side*23,y),pt(side*16,y*.67),pt(side*10,y*.67)]),'#498d8f',.78);
 oval(...pt(side*33,y),1.9,dark,i%3===0?amber:ink,.9);
 oval(...pt(y,side*33),1.7,dark,edge,.9)
 }
 for(let i=-1;i<=1;i++)for(let q of [-1,1]){
 let x=side*23,y=i*11+q*2.65;
 tri([pt(x-4,y-2,1),pt(x+4,y-2,1),pt(x+4,y+2,1),pt(x-4,y+2,1)],dark,edge,.78);
 for(let v of [-3,3])ln(pt(x+v,y-1.5,1),pt(x+v,y+1.5,1),ink,1.1)
 }
 for(let i=-4;i<=4;i++){
 let x=i*4.5;ln(pt(x,side*18,1),pt(x,side*26,1),edge,.7);
 ln(pt(x,side*22,1),pt(x,side*25,1),abs(i)%3?ink:amber,1.9)
 }
 for(let v of [-1,1]){let a=pt(28*side,28*v);cyl(...a,5,1,base,ink,.9);oval(...pt(28*side,28*v,1),2.8,dark,amber,1)}
 }
 for(let a of [-1,1])for(let i=-4;i<=4;i++){ln(pt(i*2.5,10*a,2),pt(i*2.5,14*a,2),ink,1);ln(pt(10*a,i*2.5,2),pt(14*a,i*2.5,2),ink,1)}
 for(let h of [1,4])tri([pt(-11,-11,h),pt(11,-11,h),pt(11,11,h),pt(-11,11,h)],dark,ink,.9);
 dot(P(...pt(-7,-7,4)),1.5,ink)
}
function canopy(z){
 const profile=(y,w,h)=>[[-w,y,z],[-w+2,y,z+h*.6],[-w+8,y,z+h-3],[-w+14,y,z+h],[w-14,y,z+h],[w-8,y,z+h-3],[w-2,y,z+h*.6],[w,y,z]];
 let levels=[profile(31,17,13),profile(20,24,24),profile(-4,26,36),profile(-19,22,37),profile(-24,20,34)];
 for(let k=1;k<levels.length;k++){
 let last=levels[k-1],cur=levels[k];for(let j of [6,5,4,3,2,1,0])tri([last[j],last[j+1],cur[j+1],cur[j]],['#143539','#214245','#143539','#214245'][j%4],ink,.95);
 }
 tri(levels[4],steel,ink,1.25);
 for(let a of [-1,1]){
 for(let j=0;j<4;j++){let y=j*4+1;
 ln([a*22,y,z+17-j*1.7],[a*13,y,z+31-j*1.85],dark,3.5);
 ln([a*22,y+.5,z+16-j*1.7],[a*13,y+.5,z+30-j*1.85],edge,.65)}
 tri([[a*23,-13,z+13],[a*43,-4,z],[a*43,4,z],[a*22,6,z+11]],steel,ink,.95);oval(a*39.6,0,z+1,3,base,edge,.8)
 for(let i of [4,26])dot(P(a*15,-24,z+i),1.65,ink)
 }
 const opening=r=>arc(42,a=>[r*cos(a),-24,z+17+r*sin(a)]);tri(opening(15),dark,ink,1);tri(opening(12),base,edge,.9);tri(opening(10),dark,dim,.7);
}
// All lengths are in drawing units. Separate local coordinate systems let each part
// approach on its own path before it lines up with the final mounting axis.
const points=[[-64,64],[64,64],[64,-64],[-64,-64]],posts=[[40,0],[0,40],[-40,0],[0,-40]];
const smoother=x=>(x=clamp(x),x*x*x*(10+x*(-15+6*x)));
const step=(t,a,b)=>smoother((t-a)/(b-a));
let t=0,yaw=0,pitch=0,scale=1;
function fit(a,b,release=0,span=1.15){
 return step(t,a,b)*(1-step(t,6.25+release,6.25+release+span))
}
function local(x,y,z,dx,dy,sz,az,tilt,draw){
 const back=[ox,oy,S,C,D,F,G],p=P(x,y,z);
 view(p[0]+dx,p[1]+dy,scale*sz,yaw+az,pitch+tilt);
 draw();[ox,oy,S,C,D,F,G]=back;
}
function link(a,b,color=dim){
 dash([4,5],()=>line(a,b,color,.8));dot(a,2,base,edge,.9)
}
function curve3(points,col=ink,w=1){
 c.beginPath();c.moveTo(...P(...points[0]));c.bezierCurveTo(...P(...points[1]),...P(...points[2]),...P(...points[3]));c.strokeStyle=col;c.lineWidth=w;c.stroke();
}
function wire(pts,color,width=2){
 curve3(pts,dark,width+2);curve3(pts,color,width);
}
function fastener(x,y,z,progress,r=3.4){
 let h=z+1.7,angle=progress*PI*3;
 cyl(x,y,z-9,1.5,9,med,edge,.65);
 for(let j=1;j<=5;j++)ln([x-1.4,y,z-j*1.45],[x+1.4,y,z-j*1.45+.6],ink,.54);
 cyl(x,y,z,r,1.7,med,ink,.95);
 tri(seq(6,i=>[x+r*.55*cos(tau*i/6+angle),y+r*.55*sin(tau*i/6+angle),h+.2]),dark,cyan,.68)
}
function frameCore(){
 for(let n=0;n<4;n++){
 let a=PI*.5*n;
 let L=(q,s,z)=>[q*cos(a)-s*sin(a),q*sin(a)+s*cos(a),z];
 tri([L(14,-17,-7),L(40,-7,-7),L(59,-4,-7),L(59,4,-7),L(40,7,-7),L(14,17,-7)],steel,ink,1);
 tri([L(17,-9,-6),L(38,0,-6),L(17,9,-6)],base,edge,.88);
 for(let j of [-1,1])ln(L(20,12*j,-6),L(51,3*j,-6),edge,.7);
 let [x,y]=posts[n];cyl(x,y,-6,5.1,4,med,ink,.9);oval(x,y,-2,2.25,base,cyan,.7)
 }
 box(0,0,-10,37,37,6,steel);
 for(let x of [-11,0,11])box(x,0,-4,4,29,1,base,edge,.75);
 for(let y of [-15,15])for(let x of [-16,16])bolt(x,y,-3,1.62);
}
function pack(){
 box(0,0,-14,39,77,17,'#214245',ink,1.1);
 box(0,0,3,35,73,1.2,'#0b1f22',edge);
 for(let y of [-25,25]){
 box(0,y,-15,41,8,21,steel,ink,.85);
 for(let i=-2;i<=2;i++)ln([-19,y+i,6.3],[19,y+i,6.3],dim,.6)
 }
 for(let x of [-19,19])ln([x,-37,-9],[x,37,-9],edge,.8);
 for(let j=0;j<6;j++)ln([-14,-15+j*5,4.3],[13,-15+j*5,4.3],j===0?amber:dim,1.6);
 for(let i of [-1,1])wire([[i*6,38,-3],[i*5,53,-5],[-30+i*2,45,5],[-26+i*2,25,14]],i>0?amber:edge,2);
 box(-26,22,12,10,10,5,med);
}
function engine(rot){
 motor(0,0,0,0);oval(0,0,2,11.2,null,edge,.78);
 for(let j=0;j<6;j++){
 let a=j*tau/6+rot;
 ln([4*cos(a),4*sin(a),15],[10.8*cos(a+.24),10.8*sin(a+.24),13.1],ink,1.05)
 }
 cyl(0,0,20,1.95,1.3,steel,ink,.65);
 for(let k=0;k<3;k++){let a=k*tau/3;bolt(10*cos(a),10*sin(a),.6,1.2)}
}
function cameraLens(rot){
 // Optical barrel, focus collar and front element share the Y axis.
 const ring=(r,y)=>arc(52,a=>[r*cos(a),y,r*sin(a)]);
 let last;
 for(let [r,d] of [[13,2],[15,-1],[15,-5],[14,-6],[14,-12],[16,-13],[16,-16],[14,-17],[12,-17.4],[11,-18],[9,-18.5],[7,-19],[4,-19.5]]){
 let a=ring(r,d);
 if(last)for(let j=0;j<52;j++){
 let m=(j+.5)*tau/52;
 if(-D*G*cos(m)+F*sin(m)>0)tri([last[j],last[j+1],a[j+1],a[j]],j%3===0?med:steel,dim,.4)
 }
 tri(a,r===7?'#0a7775':r===9?'#143539':dark,r===11?cyan:r===4?edge:ink,.91);
 last=a;
 }
 for(let j=0;j<38;j++){
 let a=j*tau/38+rot;
 if(-D*G*cos(a)+F*sin(a)>.1)ln([14.2*cos(a),-6.25,14.2*sin(a)],[14.2*cos(a),-11.75,14.2*sin(a)],edge,.78)
 }
 dot(P(-2.1,-20,3.6),2,white);dot(P(2,-20,-3.2),.95,cyan)
}
function aerial(){
 const line3=(a,b,w)=>{ln(a,b,dark,w+2.4);ln(a,b,edge,w);ln(a,b,white,.9)};
 line3([0,0,0],[0,10,8],4);line3([0,10,8],[0,27,34],2.1);
 line3([0,24,29],[0,36,48],5);
 line3([-16,36,48],[16,36,48],3);
 for(let x of [-17,17]){dot(P(x,36,48),2,base,cyan,.9)}
}
function ball(p,r=3){
 dot(p,r,base,cyan,1);dot(p,1.3,cyan)
}
function tag(p,x,y,s,opacity=1,right=true){
 if(mobile)return;
 alpha(opacity,()=>{
 let dir=right?1:-1,tail=[x-dir*9,y],corner=[tail[0]-dir*max(11,min(36,abs(p[0]-x)*.4)),y];
 path([p,corner,tail],'#93bcba',.9);
 ball(p);label(s,x,y,ink,14,right?'left':'right')
 })
}
function ringDetail(){
 for(let j=0;j<8;j++){
 let a=j*tau/8;
 const T=(r,q,z)=>[r*cos(a+q),r*sin(a+q),z];
 tri([T(58,-.046,9),T(63,-.063,9),T(63,.063,9),T(58,.046,9)],med,edge,.7);
 if(j%2===0)oval(...T(60.4,0,9),1.25,base,ink,.6)
 }
}
function motorCable(x,y,a){
 let u=x/64,v=y/64;
 let k=step(a,.60,1);
 if(k<.001)return;
 alpha(k,()=>{
 for(let i of [-1,0,1]){
 let pts=[[x-8*u+i*2,y-8*v,-6],[x-22*u+i*2,y-26*v,-12],[20*u+i*2,25*v,-10],[18*u+i*2,20*v,5]];
 wire(pts,[dim,amber,edge][i+1],1.25)
 }
 })
}
function scanAxis(a,b,op){
 alpha(op,()=>{link(a,b);cross(b,5,edge)})
}
function renderDrone(time){
 t=time;
 let power=fit(4.85,5.6,.01,.49),angle=fit(.17,5.95,.12,1.55),lift=fit(4.55,5.77,.01,1.45);
 let angle2=fit(2.8,4.4,.07,1.18);
 yaw=-.255+.85*angle+.045*sin(t*PI/2)*lift;
 pitch=.475+.13*fit(.4,2,.05,1.38)-.15*angle2+.12*lift+.092*sin(3.3*t)*power;
 scale=1.48+.20*fit(.35,2.75,.28,1.25)+.16*lift;
 view(320,258+12*angle-33*lift+5*power*sin(t*4.9),scale,yaw,pitch);
 let spin=max(0,t-4.9),phi=spin<.64?spin*spin*14.5:18.56*(spin-.32);
 if(t>6.18){let d=min(.61,t-6.18);phi=18.56*(6.18-4.9-.32+d-d*d/1.22)}
 const batt=fit(.64,1.93,.25,1.25),pc=fit(1.77,3.08,.24,1.15),cap=fit(2.73,3.91,.20,1.30),lens=fit(3.06,4.28,.09,1.29),aerialK=fit(3.35,4.43,.08,1.3);
 phi*= (6*tau)/(18.56*(6.18-4.9-.32+.305));
 const coords=points.map(([x,y],i)=>{
 let u=x/64,v=y/64;
 let f=fit(.14+i*.065,1.28+i*.065,.55-i*.043,1.08);
 let m=fit(.94+i*.10,2.1+i*.10,.38-i*.06,1.06);
 let r=fit(3.00+i*.135,4.50+i*.135,.135-i*.035,1.33);
 let center=P(x,y,0);
 let init=[320+u*140-v*7,254-v*64+u*7];
 let ring=[mix(init[0],center[0],f)+v*sin(PI*f)*13,mix(init[1],center[1],f)-u*sin(PI*f)*6];
 let target=P(x,y,-8),approach=smooth(m/.78);
 let mx=mix(320+u*271,target[0],approach),my=mix(253-v*51,target[1],approach)-33*step(m,0,.45)*(1-step(m,.68,1));
 let propTarget=P(x,y,10.5),ra=smooth(r/.78);
 let px=mix(320+u*213,propTarget[0],ra)-v*16*sin(PI*ra),py=mix(249-v*168,propTarget[1],ra)-35*step(r,0,.6)*(1-step(r,.62,1));
 return {x,y,u,v,i,f,m,r,center,ring,mx,my,px,py,target,propTarget}
 }).sort((a,b)=>D*(b.x-a.x)+C*(b.y-a.y));
 const order=coords;
 for(let e of order){
 const {ring,center,f,m,r,mx,my,px,py,target,propTarget}=e;
 scanAxis(center,ring,.62*(1-f));
 scanAxis([mx,my],target,.69*(1-m));
 scanAxis([px,py],propTarget,(1-r)*(.28+.47*step(r,0,.3)))
 }
 let batteryHome=P(0,0,-15);
 let bx=mix(250,batteryHome[0],batt)-37*sin(PI*batt),by=mix(425,batteryHome[1],batt)+9*sin(PI*batt);
 scanAxis([bx,by],batteryHome,.63*(1-batt));
 local(0,0,0,bx-ox,by-oy,1.11-.11*batt,.88*(1-batt),.04,pack);
 frameCore();
 for(let e of order){
 const {x,y,f,m,r,mx,my,px,py,u,v,center,ring,target,propTarget}=e;
 const drawMotor=()=>local(0,0,0,mx-ox,my-oy,1.34-.34*m,(1-m)*u*2,.08*(1-m),()=>engine((phi%tau)*u*v));
 const drawBlade=()=>local(0,0,0,px-ox,py-oy,1-.09*(1-r),0,.09*(1-r),()=>prop(0,0,0,u*v*((phi%tau)+.35+(1-r)*2.85)+u*.52,power));
 const duct=(front)=>local(0,0,0,ring[0]-ox,ring[1]-oy,1-.065*(1-f),u*v*(1-f)*.65,.04*(1-f),()=>{
 guard(0,0,front);if(front)ringDetail();else supports(0,0)
 });
 duct(false);motorCable(x,y,m);
 if(m>.86)drawMotor();
 if(r>.9)drawBlade();
 duct(true);e.drawMotor=drawMotor;e.drawBlade=drawBlade;
 }
 for(let e of order)if(e.m<=.86)e.drawMotor();
 for(let i=0;i<4;i++){
 let [x,y]=posts[i],q=fit(.9+i*.092,1.89+i*.092,.34-i*.024,1.16),d=1-q;
 let u=Math.sign(x)||Math.sign(y);
 local(x,y,0,u*36*d,(-55-i*5)*d,1,0,0,()=>{
 cyl(0,0,-2,4.25,10,steel,ink,.94,med);oval(0,0,8,2,base,amber,.8);
 for(let h of [0,3,6])oval(0,0,h,4.25,null,edge,.65)
 })
 }
 let pcOffset=(1-pc)*-150-10*sin(pc*PI);
 const centre=P(0,0,11);
 alpha(1-pc,()=>{for(let [x,y] of posts)link(P(x,y,8),[P(x,y,11)[0]+62*(1-pc),P(x,y,11)[1]+pcOffset])});
 local(0,0,11,(1-pc)*62,pcOffset,1.1-.1*pc,(1-pc)*.32,.17*(1-pc),()=>{
 pcb(0);
 for(let i=0;i<4;i++){let [x,y]=posts[i];cyl(x,y,1,4.5,2,med,ink,.72);oval(x,y,3,2.5,base,amber,.8)}
 box(0,43,1,17,10,5,med,ink,.81);ln([-6,47,6],[6,47,6],edge,.8);
 for(let j of [-1,1]){box(j*19,6,2,6,11,2,steel,edge,.66);for(let k=-1;k<2;k++)ln([j*17,k*3+6,4],[j*21,k*3+6,4],cyan,.63)}
 });
 for(let e of order)if(e.r<=.9)e.drawBlade();
 let hood=P(0,0,17),cx=mix(225,hood[0],cap)-32*sin(PI*cap),cy=mix(106,hood[1],cap)-13*sin(PI*cap);
 let tail=P(0,20,32);
 let ax=mix(472,tail[0],aerialK)+29*sin(PI*aerialK),ay=mix(143,tail[1],aerialK);
 scanAxis([ax,ay],tail,(1-aerialK)*.56);
 local(0,0,0,ax-ox,ay-oy,1,.28*(1-aerialK),0,aerial);
 scanAxis([cx,cy],hood,.69*(1-cap));
 local(0,0,0,cx-ox,cy-oy,1.15-.15*cap,-.16*(1-cap),0,()=>{
 canopy(0);oval(0,0,36.55,4.6,dark,edge,.8);
 for(let q of [-1,1]){ln([q*12,-17,37],[q*12,-3,36.5],cyan,1.13);
 dot(P(q*15,-24,27),1.85,power>.1?cyan:amber)}
 });
 let lensSeat=P(0,-24,34);
 let lx=mix(391,lensSeat[0],step(lens,0,.86))+55*sin(PI*lens);
 let ly=mix(412,lensSeat[1],lens)+17*sin(PI*lens);
 scanAxis([lx,ly],lensSeat,(1-lens)*.64);
 local(0,0,0,lx-ox,ly-oy,1+.44*(1-lens),.24*(1-lens),0,()=>cameraLens(lens*4.7));
 for(let i=0;i<4;i++){
 let [x,y]=posts[i],q=fit(3.41+i*.116,4.56+i*.116,.08+i*.04,1.22),v=1-q;
 let p=P(x,y,i%2===0?18:14);
 let sx=mix([469,308,169,446][i],p[0],step(q,0,.77)),sy=mix([365,46,374,414][i],p[1],q)-sin(PI*q)*33;
 scanAxis([sx,sy],p,v*.34);local(0,0,0,sx-ox,sy-oy,1+.75*v,0,0,()=>fastener(0,0,0,q));
 }
 let g=1-step(fit(.21,1.2,.44,1.12),0,.87);
 tag([221,61],193,21,'Камера',g,false);
 tag([389,59],421,23,'Плата',g);
 tag([241,427],191,481,'Живлення',g,false);
 tag([401,396],451,476,'Об’єктив',g);
 let info=step(lift,.6,.97);
 tag(P(0,-43,34),440,64,'FPV-камера',info);
 tag(P(-64,-64,11),110,429,'Двигун',info,false);
 tag(P(64,-125,5),461,423,'Захист',info);
}
const pause=document.querySelector('#pause'),seek=document.querySelector('#seek'),caption=document.querySelector('#caption'),mq=matchMedia('(prefers-reduced-motion: reduce)');
let time=mq.matches?5.85:0,running=!mq.matches,inside=true,raf=0,last=null,held=false;
function paint(){
 c=canvas.getContext('2d');c.setTransform(canvas.width/640,0,0,canvas.height/500,0,0);c.clearRect(0,0,640,500);
 c.lineCap='round';c.lineJoin='round';
 for(let x of [12,628])for(let y of [15,484])cross([x,y],5,dim);
 renderDrone(time);
 const text=time<.3||time>=7.75?'FPV-дрон':time<1.42?'Рама':time<2.36?'Двигуни':time<3.13?'Контролер':time<4.12?'Камера':time<4.98?'Пропелери':time<6.39?'Запуск':'Деталі дрона';
 if(caption.textContent!==text)caption.textContent=text;
 seek.value=Math.round(time*1000);seek.style.setProperty('--pct',time*12.5+'%');
}
function frame(ts){
 if(last!==null)time=(time+Math.min(.075,(ts-last)/1000))%8;
 last=ts;paint();raf=requestAnimationFrame(frame);
}
function play(){
 cancelAnimationFrame(raf);last=null;
 pause.setAttribute('aria-label',running?'Призупинити анімацію':'Відтворити анімацію');
 pause.title=pause.getAttribute('aria-label');pause.classList.toggle('paused',!running);
 if(inside&&!document.hidden&&running&&!held)raf=requestAnimationFrame(frame);
}
pause.onclick=()=>{running=!running;play()};
document.querySelector('#reset').onclick=()=>{time=0;running=true;paint();play()};
seek.onpointerdown=()=>{held=true;play()};
seek.oninput=()=>{time=Number(seek.value)/1000;running=false;paint();play()};
for(let event of ['pointerup','pointercancel','blur'])seek.addEventListener(event,()=>{held=false;play()});
document.addEventListener('visibilitychange',play);
mq.addEventListener('change',()=>{running=!mq.matches;play()});
new IntersectionObserver(([entry])=>{inside=entry.isIntersecting;play()}).observe(canvas);
function resize(){
 mobile=canvas.clientWidth<510;let w=max(720,min(1680,Math.round(canvas.clientWidth*max(1.65,devicePixelRatio))));
 canvas.width=w;canvas.height=Math.round(w*500/640);paint()
}
new ResizeObserver(resize).observe(canvas);
function iron(x,y){
 c.save();c.translate(x,y);c.rotate(-.91);
 function shaft(a,b,r,s,fill,stroke=ink){path([[a,-r],[b,-s],[b,s],[a,r]],stroke,1.15,fill,true);line([a,-r*.54],[b,-s*.54],edge,.8)}
 shaft(0,42,1.2,7,med,amber);shaft(42,120,7,11,steel);
 for(let i=0;i<6;i++)shaft(60+7*i,63+7*i,9,9,dim);
 shaft(120,146,16,16,med);shaft(146,161,23,23,base);shaft(161,239,20,20,steel);
 for(let j=0;j<12;j++)line([165+6*j,-17],[165+6*j,17],dim,.7);
 shaft(239,312,20,17,med);shaft(312,333,17,11,base);shaft(333,384,6,6,steel);
 c.restore()
}
function servo(x,y,z,a,mag=1){
 box(x,y,z,69,33,45,steel);box(x,y,z+29,88,32,4,med);
 for(let q of [-1,1])oval(x+q*39,y,z+33,2.2,base,ink);
 box(x,y,z+34,67,32,9,steel);
 cyl(x-17,y,z+43,15,4,med);cyl(x-17,y,z+47,8,5,dark);
 const f=(k,l)=>[x-17+k*cos(a)-l*sin(a),y+k*sin(a)+l*cos(a),z+54];
 tri([f(-12,-6),f(35,-3),f(39,0),f(35,3),f(-12,6)],med,ink,1.3);
 for(let i=1;i<=4;i++)oval(...f(7*i+3,0),1.1,dark,ink,.8);
 bolt(...f(0,0),3.4);
}
function led(x,y,z,on){
 for(let i of [-1,1])ln([x+i*3,y,z],[x+i*3,y,z+21],ink,1.5);
 cyl(x,y,z+18,10,2,med);
 let [u,v]=P(x,y,z+20),r=8*S;
 if(on){let g=c.createRadialGradient(u,v-r,0,u,v-r,3.3*r);g.addColorStop(0,'#17f2ed8a');g.addColorStop(1,'#17f2ed00');dot([u,v-r],r*3.3,g)}
 c.beginPath();c.arc(u,v-r,r,PI,tau);c.lineTo(u+r,v);c.ellipse(u,v,r,r*F,0,0,PI);c.closePath();c.fillStyle=on?'#3bf8ed':med;c.fill();c.strokeStyle=on?'#c6fff8':ink;c.lineWidth=1.3;c.stroke();line([u-r*.55,v-r*1.3],[u-r*.55,v-r*.4],white,1.5)
}
function mini(target,i,phase=.46){
 c=target.getContext('2d');c.setTransform(2,0,0,2,0,0);c.clearRect(0,0,300,160);c.lineJoin='round';c.lineCap='round';
 if(i===0){
 let pts=[[49,130],[74,55],[98,51],[115,60],[185,60],[202,51],[226,55],[251,130],[238,141],[202,115],[98,115],[62,141]];
 path(pts,ink,1.4,steel,true);path(pts.map(([x,y])=>[x, y+4]),edge,.7);
 for(let x of [107,193]){for(let r of [21,16,7,4])dot([x,87],r,base,ink,1);
 let angle=phase*tau*1.35+(x===107?.4:2.3),pin=[x+11*cos(angle),87+10*sin(angle)];line([x,87],pin,ink,3);dot(pin,4,steel,cyan,1);
 line([x-12,51],[x-12,38],ink,2);line([x+8,56],[x+8,45],edge,2)}
 path([[143,58],[146,25],[154,25],[157,58]],ink,1,med,true);path([[137,90],[163,90],[163,109],[137,109]],edge,1,dark,true);line([143,100],[157,100],amber,1.5); for(let x of [68,213]){for(let j=0;j<4;j++)line([x+2*j,114],[x+12+2*j,101],edge,.65)} for(let i=0;i<4;i++)dot([141+i*6,79],1.4,i===min(3,Math.floor(phase*4))?cyan:edge);for(let q of [0,1])for(let j of [0,1,2]){let x=94+q*86+j*12;path([[x,121],[x+7,121]],edge,1.1)}
 }else if(i===1){view(134,97,1.72,.1,.69);pcb(0);c.save();const visit=phase*3.86, k=Math.floor(visit),fraction=visit-k;
 const x=109+18*k+18*ease(fraction,.65,.97),y=100-.53*(x-109),rise=13*(1-ease(fraction,0,.33)+ease(fraction,.62,.93));
 for(let j=0;j<4;j++){
 const p=[109+18*j,100-.53*(18*j)];dot(p,3,base,edge,1.1);
 if(visit-j>.33)dot(p,2.7,cyan);
 }
 if(fraction>.36)alpha(1-ease(fraction,.4,1),()=>path(seq(18,i=>[x+sin(i*.43+fraction*6)*i*.22,y-i*1.9*fraction]),edge,1.2));
 c.translate(x+rise*.55,y-rise);c.scale(.41,.41);iron(0,0);c.restore()
}
 else if(i===2){view(149,96,1.42,.36,.63);box(0,0,-5,112,68,6);
 for(let x=-12;x<13;x++)for(let y=-6;y<=6;y++)if(abs(y)>1)oval(x*4,y*4,1.1,.72,edge,dim,.35);led(4,6,2,phase<.3||phase>=.63);led(-23,6,2,phase>=.3&&phase<.63)}
 else{view(196,117,1.38,.38,.48);servo(0,0,0,.24+1.97*(.5-.5*cos(phase*tau)));path([[154,115],[87,115],[87,95]],cyan,1.3);path([[152,119],[81,119],[81,95]],amber,1.1);path([[48,42],[118,42],[118,94],[48,94]],ink,1.1,steel,true);line([48,53],[118,53],edge,.8);for(let j=0;j<3;j++)dot([54+j*5,47.5],1,j?edge:amber);label(phase<.19?'<':phase<.36?'</':'</>',83,73,cyan,19,'center')}
}
function courseArt(progress=1){
 c=document.querySelector('#course').getContext('2d');c.setTransform(2,0,0,2,0,0);c.lineJoin='round';c.lineCap='round';
 c.clearRect(0,0,580,330);view(290,211,1,-.43,.47);
 const A=(x,y,z)=>P(x,y,z);
 const rect=(x,y,z,w,h,fill,st,l=1)=>tri([[x-w,y-h,z],[x+w,y-h,z],[x+w,y+h,z],[x-w,y+h,z]],fill,st,l);
 rect(0,0,0,224,104,'#0e292c',dim,1.1);
 for(let x=-210;x<211;x+=30)ln([x,-103,0],[x,103,0],'#214245',.65);
 for(let y=-90;y<91;y+=30)ln([-224,y,0],[224,y,0],'#214245',.65);
 for(let x of [-224,224])for(let y of [-104,104])cross(A(x,y,0),6,edge);
 function gate(x,y,ang,r){
 const T=(a,z,d=0)=>[x+a*sin(ang)+d*cos(ang),y+a*cos(ang)-d*sin(ang),z];
 const loop=(R,depth)=>arc(76,a=>T(R*cos(a),70+R*sin(a),depth));
 for(let s of [-1,1]){
 let Y=s*r*.58;
 const foot=A(...T(Y,0));
 el(...foot,13,5,steel,edge,.9);
 ln(T(Y,1),T(Y,70-r*.8),ink,3);
 ln(T(Y,1),T(Y,70-r*.8),med,1.2)
 }
 for(let dep of [-4,4])for(let rad of [r-5,r])path(map3(loop(rad,dep)),dep<0?ink:edge,1);
 for(let i=0;i<36;i++){
 let a=tau*i/36;
 let p=(R,d)=>T(R*cos(a),70+R*sin(a),d);
 ln(p(r,-4),p(r,4),i%3?edge:ink,.76);
 if(i%3===0)ln(p(r,-4),p(r-5,-4),cyan,2.1)
 }
 }
 const trail=u=>[-240+480*u,58*Math.sin(u*tau-Math.PI*.65),70+Math.sin(u*Math.PI*4)*8];
 const route=seq(161,i=>trail(i/160));
 path(map3(route.map(([x,y])=>[x,y,.3])),'#214245',3.5);
 for(let u of [.13,.47,.84]){let [x,y,z]=trail(u);gate(x,y,.2+.13*cos(u*tau),52);dash([3,5],()=>ln([x,y,0],[x,y,z],dim,.9))}
 dash([6,5],()=>path(map3(route),edge,1.1));
 const tip=A(...trail(progress));
 path([...map3(route.slice(0,1+Math.floor(progress*160))),tip],cyan,2);
 if(progress<.99){dot(tip,9,'#17f2ed26',cyan,1);dot(tip,4,white)}

 for(let u of [0,1]){dot(A(...trail(u)),5,base,cyan,1.6);dot(A(...trail(u)),1.9,cyan)}
 for(let u of [.29,.65]){let [x,y]=A(...trail(u));path([[x-5,y-6],[x+3,y],[x-5,y+6]],ink,1.9)}
 let start=A(...trail(0)),end=A(...trail(1));
 if(innerWidth>1040){label('СТАРТ',start[0]+27,start[1]-23,ink,13,'right');label('ФІНІШ',end[0]-12,end[1]+21,ink,13,'left')}
}
function topArt(phase=1){
 c=document.querySelector('#technical').getContext('2d');c.setTransform(2,0,0,2,0,0);c.lineJoin='round';c.lineCap='round';
 c.clearRect(0,0,560,360);yaw=0;pitch=1.52;scale=1.21;view(285,186,scale,yaw,pitch);
 for(let i=0;i<2;i++){
 const LT=i===0?[65,186]:[285,9],RB=i===0?[505,186]:[285,354];
 dash([12,4,2,4],()=>line(LT,RB,dim,.8))
 }
 for(let side of [-1,1]){
 let x=285+side*172;
 line([x,33],[x,339],edge,.7);
 for(let h of [33,339]){line([x-side*77,h],[x+side*7,h],dim,.8);line([x-4,h-4],[x+4,h+4],edge,1.1)}
 for(let h=33;h<340;h+=9)line([x,h],[x+side*(h%45===33?6:3),h],dim,.6);
 }
 frameCore();
 for(let [x,y] of points){
 guard(x,y,false);supports(x,y);motorCable(x,y,1);motor(x,y,-8);prop(x,y,10,(x*y<0?.05:1)+Math.sign(x*y)*phase*tau,0);guard(x,y,true);
 local(x,y,0,0,0,1,0,0,()=>ringDetail());
 let [u,v]=P(x,y,10);
 dash([8,3],()=>{line([u-88,v],[u+88,v],dim,.6);line([u,v-88],[u,v+88],dim,.6)});
 }
 pcb(11);local(0,20,32,0,0,1,0,0,aerial);canopy(17);local(0,-24,34,0,0,1,0,0,()=>cameraLens(0));
 for(let [x,y] of posts)bolt(x,y,18,3);
 for(let [x,y] of [[40,32],[533,32],[40,337],[533,337]])cross([x,y],5,dim);
}
const cards=Array.from(document.querySelectorAll('.mini'));
const courseDrawing=document.querySelector('#course'),bottomDrawing=document.querySelector('#technical');
const glasses=document.querySelector('.glasses');
const highlights=[];
const choose=(sel,delay=0,depth=19)=>document.querySelectorAll(sel).forEach((node,i)=>{
  node.classList.add('enter');highlights.push({node,delay:delay*(i%4),depth});
});
choose('.stat',.033,15);choose('.intro>div, .intro>p',.045,16);choose('.cards article',.032,30);
choose('.tech span',.025,12);choose('.journey-copy h2,.journey-copy p,.step h3,.step p',.005,16);
choose('.trial-intro>div,.trial-intro>.lead',.044,16);choose('.box',.041,24);choose('.trial-cta',0,15);
choose('.safety-copy h2,.safety-copy p,.checklist li',.011,14);
choose('.questions h2,.questions p,.answers details',.003,15);choose('.close-copy>*,.info span',.014,17);choose('footer .wrap',0,8);
document.querySelectorAll('.glasses path,.indicator svg path,.stat svg path').forEach(el=>el.setAttribute('pathLength','1'));
const caches=new WeakMap();
let layout=[],animationJob=0;
function geometry(node){
 const r=node.getBoundingClientRect(),dy=parseFloat(getComputedStyle(node).getPropertyValue('--rise'))||0;
 return {top:r.top+scrollY-dy,h:r.height}
}
function invalidate(){
 layout=highlights.map(o=>({...o,...geometry(o.node)}));
 scrollScenes(true);
}
function scrollScenes(force=false){
 if(document.hidden)return;
 const H=innerHeight,Y=window.scrollY,still=mq.matches,docHeight=document.documentElement.scrollHeight;
 for(let o of layout){
 const {node,top,h,delay,depth}=o;
 const gap=Y+H-top;
 const v=still||top>docHeight-145?1:smooth((gap-delay*H*.64)/Math.min(180,H*.19));
 if(force||v!==o.last){
   node.style.setProperty('--shown',(.12+.88*v).toFixed(3));node.style.setProperty('--rise',((1-v)*depth).toFixed(1)+'px');
   node.style.setProperty('--lineage',v.toFixed(3));node.style.setProperty('--roll',((1-v)*90)+'deg');
   node.style.setProperty('--stroke',(1-v).toFixed(3));o.last=v;
 }
 }
 function animate(el,lo,hi,fn,staticValue=1){
  const r=el.getBoundingClientRect();
  if(!force&&!still&&(r.bottom<=0||r.top>=H))return;
  const q=still?staticValue:clamp(((H-r.top)/(H+r.height)-lo)/(hi-lo));
  if(!force&&q===caches.get(el))return;
  fn(q);caches.set(el,q);
 }
 cards.forEach((el,i)=>animate(el,.02,.91,q=>mini(el,i,q),.76));
 animate(courseDrawing,.08,.83,q=>courseArt(smooth(q)));
 animate(glasses,.01,.53,q=>{glasses.style.setProperty('--stroke',1-smooth(q));glasses.style.setProperty('--glass',smooth((q-.14)/.86))});
 animate(bottomDrawing,.03,Math.min(.9,(bottomDrawing.offsetHeight+document.querySelector('footer').offsetHeight+125)/(H+bottomDrawing.offsetHeight)),q=>topArt(smooth(q)));
}
function requestScene(){if(animationJob||document.hidden)return;animationJob=requestAnimationFrame(()=>{animationJob=0;scrollScenes()})}
let sizeJob=0;
function dimensions(){cancelAnimationFrame(sizeJob);sizeJob=requestAnimationFrame(invalidate)}
new ResizeObserver(dimensions).observe(document.body);
addEventListener('scroll',requestScene,{passive:true});
addEventListener('resize',dimensions,{passive:true});addEventListener('pageshow',dimensions);
document.addEventListener('visibilitychange',dimensions);
document.addEventListener('toggle',dimensions,true);
mq.addEventListener('change',dimensions);
resize();play();invalidate();
document.fonts.ready.then(()=>{paint();invalidate()});

})();
