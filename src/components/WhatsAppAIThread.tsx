import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Bot, Send } from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { findSpecialistAgent } from '../constants/agents';
import { authFetch, db, handleFirestoreError, OperationType, readApiResponse } from '../lib/firebase';
import { appendAIMessage } from '../services/firestoreService';
import type { AIMessage, PublicProfile, RagCitationItem } from '../types/domain';

interface Props {
  profile: PublicProfile;
  threadId: string;
  threadTitle?: string;
  agentId?: string;
  onBack: () => void;
}

function timestamp(value: unknown): string {
  if (!value || typeof value !== 'object' || !('toDate' in value) || typeof (value as {toDate?:unknown}).toDate !== 'function') return '';
  return (value as {toDate:()=>Date}).toDate().toLocaleTimeString('pt-BR', {hour:'2-digit',minute:'2-digit'});
}

export const WhatsAppAIThread: React.FC<Props> = ({profile,threadId,threadTitle,agentId,onBack}) => {
  const [messages,setMessages]=useState<AIMessage[]>([]);
  const [draft,setDraft]=useState('');
  const [sending,setSending]=useState(false);
  const [notice,setNotice]=useState('');
  const [emergency,setEmergency]=useState('');
  const endRef=useRef<HTMLDivElement>(null);
  const agent=findSpecialistAgent(agentId || '');

  useEffect(()=>{
    setMessages([]);
    const q=query(collection(db,'ai_conversations',threadId,'messages'),orderBy('createdAt','asc'),limit(80));
    return onSnapshot(q,snap=>setMessages(snap.docs.map(d=>({id:d.id,...d.data()} as AIMessage))),err=>handleFirestoreError(err,OperationType.LIST,`ai_conversations/${threadId}/messages`));
  },[threadId]);

  useEffect(()=>{endRef.current?.scrollIntoView({behavior:'smooth'});},[messages.length,sending]);

  const send=async(event:React.FormEvent)=>{
    event.preventDefault();
    const clean=draft.trim();
    if(!clean || sending) return;
    setSending(true);setNotice('');setEmergency('');
    try{
      await appendAIMessage(threadId,{role:'user',content:clean});
      setDraft('');
      const history=messages.slice(-6).map(m=>({role:m.role,content:m.content}));
      const response=await authFetch('/api/ai/chat',{method:'POST',body:JSON.stringify({message:clean,history,taskKind:'general',...(agentId?{agentId}:{})})});
      const data=await readApiResponse<{error?:string;fallbackUsed?:boolean;modelUsed?:string;emergencyGuidance?:string;citations?:RagCitationItem[];respondingAgent?:{name?:string};answer:string}>(response);
      if(!response.ok){setNotice(data.error || 'O assistente está temporariamente indisponível.');return;}
      if(data.emergencyGuidance)setEmergency(data.emergencyGuidance);
      const citations=Array.isArray(data.citations)?data.citations:[];
      const responder=data.respondingAgent?.name?String(data.respondingAgent.name)+' · ':'';
      await appendAIMessage(threadId,{role:'assistant',content:data.answer,modelUsed:`${responder}${data.modelUsed || 'Assistente'}`.slice(0,120),fallbackUsed:Boolean(data.fallbackUsed),citations:citations.map(c=>`${c.title} (${c.sourceName})`)});
      if(data.fallbackUsed)setNotice(`Resposta entregue por um modelo alternativo (${data.modelUsed || 'fallback'}).`);
    }catch(error){setNotice(error instanceof Error?error.message:'Não foi possível conectar ao assistente.');}
    finally{setSending(false);}
  };

  return <div className="flex-1 min-h-0 flex flex-col bg-[#EFEAE2] dark:bg-[#0B141A]">
    <header className="h-[62px] shrink-0 px-3 sm:px-4 flex items-center gap-3 bg-[#F0F2F5] dark:bg-[#202C33] border-b border-[#DDE3E7] dark:border-[#34434B]">
      <button type="button" onClick={onBack} aria-label="Voltar para conversas" className="lg:hidden w-9 h-9 rounded-full flex items-center justify-center text-[#54656D]"><ArrowLeft size={20}/></button>
      <div className="w-10 h-10 rounded-full bg-[#DCE8E2] text-[#008069] flex items-center justify-center shrink-0"><Bot size={21}/></div>
      <div className="min-w-0 flex-1">
        <p className="font-medium text-[15px] text-[#111B21] dark:text-[#E9EDEF] truncate">{agent?.name || threadTitle || 'Assistente de apoio'}</p>
        <p className="text-[12px] text-[#667781] dark:text-[#AEBAC1] truncate">{agent?.specialty || 'Orientação e apoio'}</p>
      </div>
    </header>

    <div className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-5 space-y-2.5" style={{backgroundImage:'radial-gradient(rgba(80,70,55,.055) .7px, transparent .7px)',backgroundSize:'18px 18px'}}>
      {!messages.length && <div className="max-w-[420px] mx-auto mt-8 px-5 py-4 rounded-lg bg-[#FFF7D6] dark:bg-[#182229] text-center shadow-sm">
        <p className="text-[13px] leading-5 text-[#54656D] dark:text-[#C5CDD2]">Esta conversa é privada. Envie uma mensagem para começar.</p>
      </div>}
      {messages.map(message=><div key={message.id} className={`flex ${message.role==='user'?'justify-end':'justify-start'}`}>
        <div className={`max-w-[88%] sm:max-w-[68%] rounded-[8px] px-2.5 py-1.5 shadow-[0_1px_1px_rgba(0,0,0,.12)] ${message.role==='user'?'bg-[#D9FDD3] text-[#111B21] rounded-tr-[2px]':'bg-white dark:bg-[#202C33] text-[#111B21] dark:text-[#E9EDEF] rounded-tl-[2px]'}`}>
          {message.role==='assistant' && <p className="text-[11px] font-semibold text-[#008069] mb-1">{agent?.name || 'Assistente de apoio'}</p>}
          <p className="text-[14px] leading-[1.42] whitespace-pre-wrap break-words">{message.content}</p>
          <div className="flex justify-end items-center gap-1 mt-1">
            {message.fallbackUsed && <span className="text-[10px] text-[#667781]">alternativo ·</span>}
            <span className="text-[10px] text-[#667781]">{timestamp(message.createdAt)}</span>
          </div>
          {message.citations?.length ? <details className="mt-1 text-[11px] text-[#54656D] dark:text-[#B4C0C6]"><summary className="cursor-pointer">Fontes consultadas</summary><div className="pt-1 space-y-1">{message.citations.map((citation,index)=><p key={index}>{citation}</p>)}</div></details>:null}
        </div>
      </div>)}
      {sending && <div className="flex justify-start"><div className="px-3 py-2 rounded-lg bg-white dark:bg-[#202C33] text-[12px] text-[#667781] shadow-sm">Digitando…</div></div>}
      <div ref={endRef}/>
    </div>

    {emergency && <div className="px-4 py-2 bg-[#FCE8E6] text-[#8A1C13] text-xs">{emergency}</div>}
    {notice && <div className="px-4 py-2 bg-[#FFF4CE] text-[#6B5100] text-xs">{notice}</div>}
    <form onSubmit={send} className="shrink-0 min-h-[66px] px-3 sm:px-5 py-2.5 flex items-center gap-2 bg-[#F0F2F5] dark:bg-[#202C33] border-t border-[#DDE3E7] dark:border-[#34434B]">
      <input value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Digite uma mensagem" className="flex-1 min-w-0 h-11 px-4 rounded-full bg-white dark:bg-[#2A3942] text-[14px] text-[#111B21] dark:text-[#E9EDEF] outline-none placeholder:text-[#667781]" />
      <button type="submit" disabled={!draft.trim()||sending} aria-label="Enviar mensagem" className="w-11 h-11 shrink-0 rounded-full bg-[#00A884] hover:bg-[#06CF9C] disabled:opacity-40 text-white flex items-center justify-center"><Send size={18}/></button>
    </form>
  </div>;
};
