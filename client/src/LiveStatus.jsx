import React,{useState} from "react";
export function useLiveStatus(){
  const [connected,setConnected]=useState(false), [updated,setUpdated]=useState(null);
  function listen(socket){
    setConnected(socket.connected);
    socket.on("connect",()=>setConnected(true));
    socket.on("disconnect",()=>setConnected(false));
    socket.on("connect_error",()=>setConnected(false));
  }
  return {connected,updated,listen,received:()=>setUpdated(new Date())};
}
export function LiveStatus({feed,error}){
  return <small className="live-feed" role="status"><i className={feed.connected && !error ? "online" : ""}/>
    {error ? "Updates delayed" : feed.connected ? "Live" : "Reconnecting…"}
    {feed.updated && " · Last updated "+feed.updated.toLocaleTimeString([], {hour:"2-digit",minute:"2-digit",second:"2-digit"})}
  </small>;
}
