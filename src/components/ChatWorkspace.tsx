import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Bot, MessageCircle, Plus, Search, Send, Users, X, CalendarDays, Settings, Sun, Moon } from 'lucide-react';
import { collection, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore';
import { buildSpecialistThreadTitle, findSpecialistAgent, inferSpecialistIdFromTitle, SPECIALIST_AGENT_CATALOG } from '../constants/agents';
import { db, handleFirestoreError, OperationType, authFetch, readApiResponse } from '../lib/firebase';
import { createAIConversation, createOrOpenDirectConversation, createOrOpenGroupConversation, sendChatMessage } from '../services/firestoreService';
import type { ActiveTab, AIConversation, ChatMessage, Conversation, PublicProfile, SupportGroup } from '../types/domain';
import { WhatsAppAIThread } from './WhatsAppAIThread';

type ActiveChat = { type: 'ai' | 'human' | 'group'; id: string; agentId?: string; title?: string } | null;
type NewMode = 'agents' | 'people' | 'groups';

interface Props {
  profile: PublicProfile;
  onNavigate: (tab: ActiveTab) => void;
  conversations: Conversation[];
  groups: SupportGroup[];
  directoryUsers: PublicProfile[];
  directoryUsersError: string | null;
  blockedUids: Set<string>;
  syncActive: boolean;
  activeConversationId: string | null;
  onSelectConversation: (id: string | null) => void;
}

function millis(value: unknown): number {
  if (value && typeof value === 'object' && 'toMillis' in value && typeof (value as {toMillis:()=>number}).toMillis === 'function') return (value as {toMillis:()=>number}).toMillis();
  if (typeof value === 'string' || typeof value === 'number') return new Date(value).getTime() || 0;
  return 0;
}
function timeLabel(value: unknown): string {
  const ms = millis(value);
  if (!ms) return '';
  const date = new Date(ms);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString('pt-BR', {hour:'2-digit', minute:'2-digit'})
    : date.toLocaleDateString('pt-BR', {day:'2-digit', month:'2-digit'});
}

export const ChatWorkspace: React.FC<Props> = ({ profile, onNavigate, conversations, groups, directoryUsers, blockedUids, syncActive, activeConversationId, onSelectConversation }) => {
  const [threads, setThreads] = useState<AIConversation[]>([]);
  const [active, setActive] = useState<ActiveChat>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [dark, setDark] = useState(document.documentElement.classList.contains('dark'));
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState('');
  const [newOpen, setNewOpen] = useState(false);
  const [newMode, setNewMode] = useState<NewMode>('agents');
  const [newSearch, setNewSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const q = query(collection(db, 'ai_conversations'), where('ownerUid', '==', profile.uid), limit(50));
    return onSnapshot(q, snap => setThreads(snap.docs.map(d => ({id:d.id, ...d.data()} as AIConversation)).sort((a,b)=>millis(b.updatedAt)-millis(a.updatedAt))), err => handleFirestoreError(err, OperationType.LIST, 'ai_conversations'));
  }, [profile.uid]);

  useEffect(() => {
    if (!activeConversationId) return;
    const conv = conversations.find(c => c.id === activeConversationId);
    if (conv) setActive({type: conv.type === 'group' ? 'group' : 'human', id: conv.id});
  }, [activeConversationId, conversations]);

  useEffect(() => {
    if (active?.type === 'human' || active?.type === 'group') onSelectConversation(active.id);
    else onSelectConversation(null);
  }, [active, onSelectConversation]);

  const activeHuman = active && active.type !== 'ai' ? conversations.find(c=>c.id===active.id) ?? null : null;
  const activeThread = active?.type === 'ai' ? threads.find(t=>t.id===active.id) ?? null : null;
  const agentId = active?.type === 'ai' ? (active.agentId || inferSpecialistIdFromTitle(activeThread?.title)) : '';
  const visibleConversations = useMemo(() => {
    const combined = [
      ...conversations.filter(c=>!blockedUids.has(c.participantUids.find(uid=>uid!==profile.uid) || '')).map(c=>({kind:'human' as const,id:c.id,title:c.title,preview:c.lastMessagePreview,updated:c.lastMessageAt,item:c})),
      ...threads.map(t=>({kind:'ai' as const,id:t.id,title:t.title,preview:findSpecialistAgent(inferSpecialistIdFromTitle(t.title))?.specialty || 'Assistente geral',updated:t.updatedAt,item:t}))
    ].sort((a,b)=>millis(b.updated)-millis(a.updated));
    const term=search.trim().toLowerCase();
    return combined.filter(c=>(!term || c.title.toLowerCase().includes(term) || c.preview.toLowerCase().includes(term)) && (filter==='all' || (filter==='groups' && c.kind==='human' && c.item.type==='group') || (filter==='favorites' && c.kind==='ai') || (filter==='people' && c.kind==='human' && c.item.type!=='group')));
  }, [conversations, threads, search, blockedUids, profile.uid, filter]);

  const startAI = async (id='') => {
    setCreating(true); setNotice('');
    try {
      const existing=threads.find(t=>inferSpecialistIdFromTitle(t.title)===id && (id || t.title.toLowerCase().includes('assistente geral')));
      const title=existing?.title || (id ? buildSpecialistThreadTitle(id) : 'Assistente geral');
      const threadId=existing?.id || await createAIConversation(profile.uid, title);
      setActive({type:'ai',id:threadId,agentId:id,title});
      setNewOpen(false); setNewSearch('');
    } catch(e) { setNotice(e instanceof Error ? e.message : 'Não foi possível iniciar a conversa.'); }
    finally { setCreating(false); }
  };

  const startDirect = async (person: PublicProfile) => {
    setCreating(true); setNotice('');
    try {
      const id=await createOrOpenDirectConversation({myUid:profile.uid,myName:profile.displayName,otherUid:person.uid,otherName:person.displayName});
      setActive({type:'human',id}); setNewOpen(false); setNewSearch('');
    } catch(e) { setNotice(e instanceof Error ? e.message : 'Não foi possível abrir a conversa.'); }
    finally { setCreating(false); }
  };

  const startGroup = async (group: SupportGroup) => {
    setCreating(true); setNotice('');
    try {
      const id=await createOrOpenGroupConversation({groupId:group.id,groupName:group.name,myUid:profile.uid,myName:profile.displayName});
      setActive({type:'group',id}); setNewOpen(false); setNewSearch('');
    } catch(e) { setNotice(e instanceof Error ? e.message : 'Não foi possível abrir o grupo.'); }
    finally { setCreating(false); }
  };

  useEffect(() => {
    const el=listRef.current;
    if (el && el.scrollHeight-el.scrollTop-el.clientHeight<180) endRef.current?.scrollIntoView({behavior:'smooth'});
  }, [draft]);

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!activeHuman || !draft.trim() || sending) return;
    const body=draft.trim();
    setSending(true); setNotice('');
    try {
      const moderation=await authFetch('/api/moderation/screen',{method:'POST',body:JSON.stringify({text:body})});
      const result=await readApiResponse<{allowed?:boolean;reasons?:string[];emergencyGuidance?:string}>(moderation);
      if (!moderation.ok || !result.allowed) { setNotice(result.reasons?.[0] || 'Não foi possível enviar esta mensagem.'); return; }
      await sendChatMessage({conversationId:activeHuman.id,senderUid:profile.uid,senderName:profile.displayName,body});
      setDraft('');
      setNotice(result.emergencyGuidance || '');
    } catch(e) { setNotice(e instanceof Error ? e.message : 'Falha ao enviar mensagem.'); }
    finally { setSending(false); }
  };

  const people = directoryUsers.filter(u=>u.uid!==profile.uid && !blockedUids.has(u.uid) && (!newSearch || u.displayName.toLowerCase().includes(newSearch.toLowerCase())));
  const availableGroups = groups.filter(g=>!newSearch || g.name.toLowerCase().includes(newSearch.toLowerCase()));
  const agents = SPECIALIST_AGENT_CATALOG.filter(a=>!newSearch || a.name.toLowerCase().includes(newSearch.toLowerCase()) || a.specialty.toLowerCase().includes(newSearch.toLowerCase()));
  const selected = (id:string, kind:'ai'|'human') => active?.id===id && active.type===kind;

  return (
    <div className="h-full min-h-0 w-full flex overflow-hidden rounded-none border-0 bg-[#EFEAE2] dark:bg-[#0B141A] font-[Segoe_UI,Helvetica,Arial,sans-serif]">

      <nav aria-label="Navegação do chat" className="hidden md:flex w-[60px] shrink-0 flex-col items-center justify-between bg-[#F0F2F5] dark:bg-[#202C33] border-r border-[#DDE3E7] dark:border-[#34434B] py-3">
        <div className="flex flex-col items-center gap-3">
          <button title="Conversas" aria-label="Conversas" className="w-10 h-10 rounded-full bg-[#D9FDD3] text-[#008069] flex items-center justify-center"><MessageCircle size={20}/></button>
          <button title="Grupos de apoio" aria-label="Grupos de apoio" onClick={()=>onNavigate('groups')} className="w-10 h-10 rounded-full text-[#54656D] hover:bg-black/5 flex items-center justify-center"><Users size={19}/></button>
          <button title="Eventos" aria-label="Eventos" onClick={()=>onNavigate('events')} className="w-10 h-10 rounded-full text-[#54656D] hover:bg-black/5 flex items-center justify-center"><CalendarDays size={19}/></button>
          <button title="Comunidade" aria-label="Comunidade" onClick={()=>onNavigate('community')} className="w-10 h-10 rounded-full text-[#54656D] hover:bg-black/5 flex items-center justify-center"><MessageCircle size={19}/></button>
        </div>
        <div className="flex flex-col items-center gap-3">
          <button title="Alternar tema" aria-label="Alternar tema" onClick={()=>{document.documentElement.classList.toggle('dark');setDark(v=>!v);}} className="w-10 h-10 rounded-full text-[#54656D] flex items-center justify-center">{dark?<Sun size={19}/>:<Moon size={19}/>}</button>
          <button title="Configurações" aria-label="Configurações" onClick={()=>onNavigate('profile')} className="w-10 h-10 rounded-full text-[#54656D] flex items-center justify-center"><Settings size={19}/></button>
        </div>
      </nav>
      <aside className={`w-full sm:w-[360px] xl:w-[400px] shrink-0 flex-col border-r border-[#DDE5E1] dark:border-[#24332D] ${active ? 'hidden lg:flex' : 'flex'}`}>
        <div className="h-[60px] px-4 flex items-center justify-between bg-[#F0F2F5] dark:bg-[#202C33] border-b border-[#DDE3E7] dark:border-[#34434B]">
          <h2 className="text-[20px] font-bold tracking-[-.4px] text-[#111B21] dark:text-[#E9EDEF]">Conversas</h2>
          <div className="flex items-center gap-2">
            <button type="button" title="Seu perfil" onClick={()=>onNavigate('profile')} className="w-8 h-8 rounded-full overflow-hidden bg-[#DCE8E2]"><img src={profile.avatarUrl || '/src/assets/images/avatar_community_host_1796960603004.jpg'} alt="Perfil" className="w-full h-full object-cover"/></button>
            <button onClick={()=>{setNewMode('agents');setNewOpen(true);setNewSearch('');}} className="w-9 h-9 rounded-full text-[#54656D] hover:bg-black/5 flex items-center justify-center" aria-label="Nova conversa"><Plus size={21}/></button>
          </div>
        </div>
        <div className="px-3 pt-2 pb-2 border-b border-[#E9EDEF] dark:border-[#263238]"><div className="relative"><Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#6B7B74]"/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Pesquisar" className="w-full h-9 rounded-lg bg-[#F0F2F5] dark:bg-[#202C33] pl-9 pr-3 text-[13px] outline-none placeholder:text-[#667781]"/></div></div>
        <div className="px-3 py-2 flex items-center gap-2 border-b border-[#E9EDEF] dark:border-[#263238] overflow-x-auto">{['Tudo','Agentes','Pessoas','Grupos'].map((v,i)=><button key={v} onClick={()=>setFilter(['all','favorites','people','groups'][i])} className={'shrink-0 rounded-full px-3 py-1.5 text-[12px] font-medium border '+(filter===['all','favorites','people','groups'][i]?'bg-[#D9FDD3] text-[#176B42] border-transparent dark:bg-[#164D3B] dark:text-[#D9FDD3]':'border-[#D8E0E4] text-[#54656D] dark:border-[#34434B] dark:text-[#B4C0C6]')}>{v}</button>)}</div><div className="flex-1 overflow-y-auto">
          {visibleConversations.map(c=><button key={c.id} onClick={()=>setActive(c.kind==='ai'?{type:'ai',id:c.id,agentId:inferSpecialistIdFromTitle(c.title),title:c.title}:{type:c.item.type==='group'?'group':'human',id:c.id,title:c.title})} className={`w-full flex items-center gap-3 px-3 py-3 text-left hover:bg-[#F5F6F6] dark:hover:bg-[#1B2923] border-b border-[#EFF3F1] dark:border-[#24332D] ${selected(c.id,c.kind)?'bg-[#E8F3EF] dark:bg-[#193029]':''}`}>
            <div className={`w-12 h-12 shrink-0 rounded-full flex items-center justify-center font-semibold ${c.kind==='ai'?'bg-[#E5F1ED] text-[#1E6B5C]':'bg-[#E9EFEA] text-[#28473E]'}`}>{c.kind==='ai'?<Bot size={21}/>:c.item.type==='group'?<Users size={21}/>:directoryUsers.find(u=>u.uid!==profile.uid&&c.item.participantUids.includes(u.uid))?.avatarUrl?<img src={directoryUsers.find(u=>u.uid!==profile.uid&&c.item.participantUids.includes(u.uid))?.avatarUrl} alt="" className="w-full h-full object-cover"/>:c.title.slice(0,1).toUpperCase()}</div>
            <div className="min-w-0 flex-1"><div className="flex justify-between gap-2"><span className="font-medium text-[14px] truncate">{c.title}</span><span className="text-[11px] text-[#6B7B74]">{timeLabel(c.updated)}</span></div><p className="text-[13px] text-[#667781] truncate mt-1">{c.preview || 'Toque para conversar'}</p></div>
          </button>)}
          {!visibleConversations.length && <div className="p-8 text-center text-sm text-[#6B7B74]">Nenhuma conversa ainda.<br/>Toque em + para começar.</div>}
        </div>
      </aside>

      <section className={`flex-1 min-w-0 min-h-0 flex-col bg-[#EFEAE2] dark:bg-[#0B141A] ${active?'flex':'hidden lg:flex'}`}>
        {active?.type==='ai' ? <WhatsAppAIThread profile={profile} threadId={active.id} threadTitle={activeThread?.title || active.title} agentId={agentId} onBack={()=>setActive(null)}/> :
        activeHuman ? <HumanThread key={activeHuman.id} conversation={activeHuman} profile={profile} directoryUsers={directoryUsers} draft={draft} setDraft={setDraft} sending={sending} onSend={send} notice={notice} messagesRef={listRef} endRef={endRef} onBack={()=>setActive(null)}/> :
        <div className="flex-1 flex flex-col items-center justify-center text-center p-8"><div className="w-16 h-16 rounded-full bg-[#E2EFE9] text-[#1E6B5C] flex items-center justify-center mb-4"><MessageCircle size={30}/></div><h3 className="font-semibold text-lg">Rede de Apoio</h3><p className="text-sm text-[#6B7B74] mt-1">Selecione uma conversa ou comece uma nova.</p><button onClick={()=>setNewOpen(true)} className="mt-4 px-4 py-2 rounded-lg bg-[#1E6B5C] text-white text-sm">Nova conversa</button></div>}
      </section>

      {newOpen && <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={()=>setNewOpen(false)}>
        <div className="w-full sm:max-w-md bg-white dark:bg-[#141D1A] rounded-t-2xl sm:rounded-2xl p-4 shadow-xl" onClick={e=>e.stopPropagation()}>
          <div className="flex items-center justify-between mb-3"><h3 className="font-semibold">Nova conversa</h3><button onClick={()=>setNewOpen(false)} aria-label="Fechar"><X size={20}/></button></div>
          <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#F1F5F3] dark:bg-[#0D1311] mb-3">
            {(['agents','people','groups'] as NewMode[]).map(m=><button key={m} onClick={()=>setNewMode(m)} className={`py-2 rounded-md text-xs font-medium ${newMode===m?'bg-white dark:bg-[#26362F] shadow-sm':''}`}>{m==='agents'?'Agentes':m==='people'?'Pessoas':'Grupos'}</button>)}
          </div>
          <input autoFocus value={newSearch} onChange={e=>setNewSearch(e.target.value)} placeholder="Buscar..." className="w-full h-10 px-3 rounded-lg bg-[#F1F5F3] dark:bg-[#0D1311] text-sm outline-none mb-2"/>
          <div className="max-h-[55dvh] overflow-y-auto">
            {newMode==='agents' && <><button disabled={creating} onClick={()=>void startAI('')} className="w-full p-3 text-left rounded-lg hover:bg-[#F1F5F3] flex items-center gap-3"><Bot size={20}/><span className="text-sm">Assistente geral</span></button>{agents.map(a=><button key={a.id} disabled={creating} onClick={()=>void startAI(a.id)} className="w-full p-3 text-left rounded-lg hover:bg-[#F1F5F3] dark:hover:bg-[#1B2923]"><p className="text-sm font-medium">{a.name}</p><p className="text-xs text-[#6B7B74]">{a.specialty}</p></button>)}</>}
            {newMode==='people' && people.map(p=><button key={p.uid} disabled={creating} onClick={()=>void startDirect(p)} className="w-full p-3 text-left rounded-lg hover:bg-[#F1F5F3] text-sm">{p.displayName}</button>)}
            {newMode==='groups' && availableGroups.map(g=><button key={g.id} disabled={creating} onClick={()=>void startGroup(g)} className="w-full p-3 text-left rounded-lg hover:bg-[#F1F5F3] text-sm"><p className="font-medium">{g.name}</p><p className="text-xs text-[#6B7B74]">{g.category}</p></button>)}
          </div>
          {notice && <p className="text-xs text-red-600 mt-2">{notice}</p>}
          {creating && <p className="text-xs text-[#6B7B74] mt-2">Abrindo conversa...</p>}
        </div>
      </div>}
    </div>
  );
};

function HumanThread({conversation,profile,directoryUsers,draft,setDraft,sending,onSend,notice,messagesRef,endRef,onBack}:{conversation:Conversation;profile:PublicProfile;directoryUsers:PublicProfile[];draft:string;setDraft:(v:string)=>void;sending:boolean;onSend:(e:React.FormEvent)=>void;notice:string;messagesRef:React.RefObject<HTMLDivElement|null>;endRef:React.RefObject<HTMLDivElement|null>;onBack:()=>void}) {
  const [messages,setMessages]=useState<ChatMessage[]>([]);
  const [searchOpen,setSearchOpen]=useState(false);
  const [searchTerm,setSearchTerm]=useState('');
  const otherProfile=directoryUsers.find(u=>u.uid!==profile.uid&&conversation.participantUids.includes(u.uid));
  const filteredMessages=messages.filter(m=>!searchTerm.trim()||m.body.toLowerCase().includes(searchTerm.trim().toLowerCase()));
  useEffect(()=>{
    const q=query(collection(db,'conversations',conversation.id,'messages'),orderBy('createdAt','asc'),limit(120));
    return onSnapshot(q,snap=>setMessages(snap.docs.map(d=>({id:d.id,...d.data()} as ChatMessage))),err=>handleFirestoreError(err,OperationType.LIST,`conversations/${conversation.id}/messages`));
  },[conversation.id]);
  useEffect(()=>{endRef.current?.scrollIntoView({behavior:'smooth'});},[messages.length,endRef]);
  return <div className="flex-1 min-h-0 flex flex-col">
    <header className="h-[62px] shrink-0 px-3 sm:px-5 bg-[#F0F2F5] dark:bg-[#202C33] border-b border-[#DDE3E7] dark:border-[#34434B] flex items-center gap-3"><button onClick={onBack} className="lg:hidden" aria-label="Voltar"><ArrowLeft size={20}/></button><div className="w-10 h-10 rounded-full overflow-hidden shrink-0 bg-[#DCE8E2] text-[#008069] flex items-center justify-center">{conversation.type==='group'?<Users size={19}/>:otherProfile?.avatarUrl?<img src={otherProfile.avatarUrl} alt="" className="w-full h-full object-cover"/>:conversation.title.slice(0,1).toUpperCase()}</div><div className="min-w-0 flex-1"><p className="font-medium text-[15px] text-[#111B21] dark:text-[#E9EDEF] truncate">{conversation.title}</p><p className="text-xs text-[#667781] dark:text-[#AEBAC1]">{conversation.type==='group'?'Grupo de apoio':'Conversa privada'}</p></div><button type="button" onClick={()=>setSearchOpen(v=>!v)} aria-label="Pesquisar mensagens" title="Pesquisar mensagens" className="w-9 h-9 rounded-full text-[#54656D] hover:bg-black/5 flex items-center justify-center"><Search size={19}/></button></header>
    {searchOpen && <div className="h-12 shrink-0 px-4 flex items-center gap-2 bg-white dark:bg-[#202C33] border-b border-[#DDE3E7] dark:border-[#34434B]"><Search size={16} className="text-[#667781]"/><input autoFocus value={searchTerm} onChange={e=>setSearchTerm(e.target.value)} placeholder="Pesquisar nesta conversa" className="flex-1 min-w-0 text-sm bg-transparent outline-none"/><button type="button" onClick={()=>{setSearchTerm('');setSearchOpen(false);}} aria-label="Fechar pesquisa" className="text-[#667781] text-xl">×</button></div>}
    <div ref={messagesRef} className="flex-1 min-h-0 overflow-y-auto p-3 sm:px-6 sm:py-5 space-y-2.5" style={{backgroundImage:'radial-gradient(rgba(80,70,55,.055) .7px, transparent .7px)',backgroundSize:'18px 18px'}}>
      {!messages.length && <p className="text-center text-xs text-[#6B7B74] mt-8">Esta conversa está vazia. Envie a primeira mensagem.</p>}
      {filteredMessages.map(m=>{const mine=m.senderUid===profile.uid && !m.agentId;return <div key={m.id} className={`flex ${mine?'justify-end':'justify-start'}`}><div className={`max-w-[88%] sm:max-w-[68%] rounded-[8px] px-2.5 py-1.5 shadow-[0_1px_1px_rgba(0,0,0,.12)] ${mine?'bg-[#D9FDD3] text-[#111B21] rounded-tr-[2px]':'bg-white dark:bg-[#202C33] rounded-tl-[2px]'}`}>{!mine&&<p className="text-[11px] font-semibold text-[#1E6B5C] mb-1">{m.agentId?findSpecialistAgent(m.agentId)?.name || 'Agente':m.senderName}</p>}<p className="text-[14px] leading-[1.45] whitespace-pre-wrap break-words">{m.body}</p><p className="text-[10px] text-right text-[#6B7B74] mt-1">{timeLabel(m.createdAt)}</p></div></div>})}
      <div ref={endRef}/>
    </div>
    {notice && <p className="px-4 py-2 text-xs text-amber-700 bg-amber-50 dark:bg-amber-950/30">{notice}</p>}
    <form onSubmit={onSend} className="px-3 sm:px-5 py-2.5 bg-[#F0F2F5] dark:bg-[#202C33] border-t border-[#DDE3E7] dark:border-[#34434B] flex items-center gap-2"><textarea value={draft} onChange={e=>setDraft(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();(e.currentTarget.form as HTMLFormElement)?.requestSubmit();}}} rows={1} placeholder="Digite uma mensagem" className="flex-1 resize-none max-h-28 min-h-11 rounded-full bg-white dark:bg-[#2A3942] px-4 py-3 text-sm outline-none"/><button disabled={sending||!draft.trim()} className="w-11 h-11 rounded-full bg-[#00A884] text-white disabled:opacity-40 flex items-center justify-center" aria-label="Enviar"><Send size={18}/></button></form>
  </div>;
}
