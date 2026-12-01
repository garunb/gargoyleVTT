/* Adaptador Socket.IO-like para WebSocket nativo. Sem dependências externas. */
(function(global){
  global.io=function(){
    const listeners=new Map(), pending=new Map();let ws=null,connected=false,sequence=0,delay=750,closed=false;
    const api={get connected(){return connected;},on(event,fn){if(!listeners.has(event))listeners.set(event,[]);listeners.get(event).push(fn);return api;},
      timeout(ms){return {emit(event,data,callback){if(!connected){callback(new Error('offline'));return;}
        const id=++sequence,t=setTimeout(()=>{pending.delete(id);callback(new Error('timeout'));},ms);
        pending.set(id,{callback,t});try{ws.send(JSON.stringify({id,event,data}));}catch(e){clearTimeout(t);pending.delete(id);callback(e);}
      }}},disconnect(){closed=true;ws?.close();}};
    function notify(name,payload){for(const fn of listeners.get(name)||[])try{fn(payload);}catch(e){console.error(e);}}
    function connect(){if(closed)return;
      ws=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws');
      ws.onopen=()=>{connected=true;delay=750;notify('connect');};
      ws.onmessage=e=>{try{const msg=JSON.parse(e.data);if(msg.ack!==undefined){const p=pending.get(msg.ack);if(p){clearTimeout(p.t);pending.delete(msg.ack);p.callback(null,msg.response);}return;}notify(msg.event,msg.data);}catch(err){console.warn('Mensagem de rede inválida',err);}};
      ws.onclose=()=>{const was=connected;connected=false;for(const p of pending.values()){clearTimeout(p.t);p.callback(new Error('Desconectado'));}pending.clear();if(was)notify('disconnect');if(!closed)setTimeout(connect,delay=Math.min(delay*1.5,5000));};
      ws.onerror=()=>{};
    }connect();return api;
  };
})(window);
