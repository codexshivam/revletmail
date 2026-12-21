import React,{useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import Login from '@/app/login/page';
function Inbox(){
 const [state,set]=useState('Checking session');
 useEffect(()=>{void fetch('/api/auth/me',{cache:'no-store'}).then(async r=>{const j=await r.json();set(r.ok&&j.ok?'Mailbox: '+j.user.email:'Session '+r.status);});},[]);
 return <main id="session-result">{state}</main>;
}
createRoot(document.getElementById('root')!).render(location.pathname==='/login'?<Login />:<Inbox />);
