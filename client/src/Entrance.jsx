import {Photo} from "./Photo";
import React,{useState} from 'react';
import {Link} from 'react-router-dom';
import {ArrowRight,Eye,EyeOff,KeyRound,Mail,LayoutDashboard,Utensils,ClipboardList,Receipt,ChartColumn,ChefHat,BellRing} from 'lucide-react';
export function Brand(){
  return <span className="qd-lockup"><span className="qd-mark"><img src="/quickdine-emblem.png" alt=""/></span><span>Quick<i>Dine</i></span></span>;
}
const icons={'/dashboard':LayoutDashboard,'/manage':Utensils,'/operations':ClipboardList,'/billing':Receipt,'/analytics':ChartColumn,'/kitchen':ChefHat,'/waiter':BellRing};
export function NavIcon({path}){const Icon=icons[path]||Utensils;return <Icon size={18} strokeWidth={1.65} aria-hidden="true"/>;}
export function Entrance({login,setLogin,values,setValues,submit,error,busy}){
 const [visible,show]=useState(false);
 const update=k=>e=>setValues({...values,[k]:e.target.value});
 const demos=[['Saffron Table','owner@saffrontabledemo.demo'],['Coastal Spice','owner@coastalspicedemo.demo'],
   ['Saffron waiter','waiter@saffrontabledemo.demo'],['Saffron kitchen','kitchen@saffrontabledemo.demo']];
 return <main className="service-entry">
  <header className="entry-mast"><Brand/><span>Restaurant workspace</span></header>
  <section className="entrance-scene" aria-label="QuickDine restaurant workspace">
   <div className="scene-caption"><h2>Smart Dining.<br/><em>Simplified.</em></h2></div>
  </section>
  <section className="entrance-panel"><div className="entrance-form">
   <div className="docket-head"><span><KeyRound size={15}/>{login?'Staff access':'Owner registration'}</span><time dateTime={new Date().toLocaleDateString('en-CA')}>{new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short'}).format(new Date())}</time></div>
   <h1>{login?'Welcome back.':'Open your workspace.'}</h1>
   <p>{import.meta.env.DEV && location.port === "5174" ? "Temporary demo workspace · Demo data resets on restart." : login?'Sign in to your restaurant workspace.':'Set up your restaurant and its owner account.'}</p>
   <form onSubmit={submit}>
    {!login&&<><label>Your name<input autoComplete="name" required value={values.name} onChange={update('name')}/></label><label>Restaurant name<input autoComplete="organization" required value={values.restaurantName} onChange={update('restaurantName')}/></label></>}
    {!login && <fieldset className="registration-fields"><legend>Restaurant details</legend>
      <label>Full restaurant address<textarea required autoComplete="street-address" maxLength={300} placeholder="Street, area, city, state and PIN code" value={values.address} onChange={update("address")}/></label>
      <label>Restaurant phone<input required type="tel" autoComplete="tel" maxLength={40} value={values.phone} onChange={update("phone")}/></label>
      <label>Opening hours<input required maxLength={150} placeholder="Mon–Sat, 10 am–10 pm" value={values.hours} onChange={update("hours")}/></label>
      <p>Optional logo · PNG, JPEG or WebP, up to 400 KB.</p>
      <Photo label="Restaurant logo" value={values.logoUrl} onChange={v=>setValues(d=>({...d,logoUrl:v}))}/>
    </fieldset>}
    <label>Email address<div className="entry-input"><Mail size={17}/><input type="email" autoComplete="username" placeholder="Email address" required value={values.email} onChange={update('email')}/></div></label>
    <div><div className="entry-row"><label htmlFor="qd-password">Password</label>{login&&<Link to="/forgot">Forgot password?</Link>}</div><div className="entry-input"><input id="qd-password" type={visible?'text':'password'} required minLength={8} autoComplete={login?'current-password':'new-password'} value={values.password} onChange={update('password')} placeholder="Password (8+ characters)"/><button type="button" aria-label={visible?'Hide password':'Show password'} aria-pressed={visible} onClick={()=>show(!visible)}>{visible?<EyeOff size={17}/>:<Eye size={17}/>}</button></div></div>
    {error&&<p role="alert" className="entry-error">{error}</p>}
    <button disabled={busy} className="entry-submit">{busy?'Please wait…':login?'Sign in':'Create workspace'}<ArrowRight size={18}/></button>
   </form>
   {login && import.meta.env.DEV && location.port === "5173" && ["localhost","127.0.0.1"].includes(location.hostname) &&
     <p><a href="http://127.0.0.1:5174/login">Open local demo login</a></p>}
   {login&&import.meta.env.DEV&&<details className="demo-chooser"><summary>Use a demo account</summary><div>{[...demos,["Super admin","admin@quickdine.demo"]].map(([name,email])=><button key={email} type="button" disabled={busy} onClick={()=>setValues({...values,email,password:'QuickDine@123'})}>{name}<ArrowRight size={14}/></button>)}</div></details>}
   <div className="entry-switch">{login?'New to QuickDine?':'Already registered?'} <button disabled={busy} onClick={()=>setLogin(!login)}>{login?'Register your restaurant':'Sign in'}</button></div>
  </div></section>
 </main>;
}
