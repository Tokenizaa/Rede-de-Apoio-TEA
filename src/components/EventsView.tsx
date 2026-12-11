import React, { useEffect, useState } from 'react';
import { Calendar, MapPin, Plus, Users, Video } from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  createCommunityEvent,
  createUserNotification,
  toggleEventRegistration,
} from '../services/firestoreService';
import type { CommunityEvent, PublicProfile } from '../types/domain';

interface EventsViewProps {
  profile: PublicProfile;
  events: CommunityEvent[];
}

export const EventsView: React.FC<EventsViewProps> = ({ profile, events }) => {
  const [registeredIds, setRegisteredIds] = useState<Set<string>>(new Set());
  const [publicNamesByEvent, setPublicNamesByEvent] = useState<Record<string, string[]>>({});
  const [showPublicNameOnRegister, setShowPublicNameOnRegister] = useState(false);

  const [showCreate, setShowCreate] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<'online' | 'presencial'>('online');
  const [locationOrLink, setLocationOrLink] = useState('');
  const [startsAt, setStartsAt] = useState('2026-12-20 19:00');
  const [capacity, setCapacity] = useState(30);

  useEffect(() => {
    const loadRegistrations = async () => {
      const nextReg = new Set<string>();
      const nextNames: Record<string, string[]> = {};
      for (const ev of events.slice(0, 12)) {
        try {
          const snap = await getDocs(
            query(
              collection(db, 'events', ev.id, 'registrations'),
              where('showInPublicList', '==', true),
              limit(25),
            ),
          );
          nextNames[ev.id] = snap.docs.map((d) => String(d.data().displayName));

          const mySnap = await getDocs(
            query(
              collection(db, 'events', ev.id, 'registrations'),
              where('uid', '==', profile.uid),
              limit(1),
            ),
          );
          if (!mySnap.empty) nextReg.add(ev.id);
        } catch {
          // ignore if unavailable
        }
      }
      setRegisteredIds(nextReg);
      setPublicNamesByEvent(nextNames);
    };
    if (events.length > 0) loadRegistrations();
  }, [events, profile.uid]);

  const handleToggleReg = async (ev: CommunityEvent) => {
    const isNowRegistered = await toggleEventRegistration({
      event: ev,
      uid: profile.uid,
      displayName: profile.displayName,
      showInPublicList: showPublicNameOnRegister,
    });
    setRegisteredIds((prev) => {
      const copy = new Set(prev);
      if (isNowRegistered) copy.add(ev.id);
      else copy.delete(ev.id);
      return copy;
    });
    if (isNowRegistered) {
      await createUserNotification(
        profile.uid,
        'event',
        'Inscrição confirmada',
        `Você confirmou presença em "${ev.title}" (${ev.startsAt}).`,
      );
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    await createCommunityEvent({
      title,
      description,
      mode,
      locationOrLink,
      startsAt,
      capacity: Number(capacity) || 20,
      organizerUid: profile.uid,
      organizerName: profile.displayName,
    });
    setShowCreate(false);
    setTitle('');
    setDescription('');
    setLocationOrLink('');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Eventos, rodas de conversa e encontros</h2>
          <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
            Encontros online e presenciais com respeito à sua privacidade na lista de participantes.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowCreate(true)}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Criar evento
        </button>
      </div>

      <label className="flex items-center gap-2.5 text-xs text-[#4A5A54] dark:text-[#A3B5AE] bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-xl px-4 py-3 cursor-pointer">
        <input
          type="checkbox"
          checked={showPublicNameOnRegister}
          onChange={(e) => setShowPublicNameOnRegister(e.target.checked)}
        />
        <span>Ao me inscrever, autorizo exibir meu nome de perfil na lista pública do encontro (opcional).</span>
      </label>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {events.map((ev) => {
          const registered = registeredIds.has(ev.id);
          const openSlots = Math.max(0, ev.capacity - ev.registeredCount);
          const publicAttendees = publicNamesByEvent[ev.id] ?? [];

          return (
            <article
              key={ev.id}
              className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl overflow-hidden flex flex-col justify-between"
            >
              {ev.imageUrl && (
                <div className="h-44 w-full bg-[#DCE6E1] dark:bg-[#192420]">
                  <img
                    src={ev.imageUrl}
                    alt={ev.title}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                    className="w-full h-full object-cover"
                  />
                </div>
              )}

              <div className="p-5 space-y-3 flex-1 flex flex-col justify-between">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#6B7B74] dark:text-[#84968F]">
                    <span className="inline-flex items-center gap-1">
                      {ev.mode === 'online' ? <Video className="w-3.5 h-3.5" /> : <MapPin className="w-3.5 h-3.5" />}
                      {ev.mode === 'online' ? 'Online' : 'Presencial'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1 tabular-nums">
                      <Calendar className="w-3.5 h-3.5" />
                      {ev.startsAt}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{openSlots} vagas restantes</span>
                  </div>

                  <h3 className="text-lg font-semibold">{ev.title}</h3>
                  <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE] leading-relaxed">
                    {ev.description}
                  </p>
                  <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                    Organização: {ev.organizerName} · Local/Acesso: {ev.locationOrLink}
                  </p>
                  {publicAttendees.length > 0 && (
                    <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE] inline-flex items-center gap-1">
                      <Users className="w-3.5 h-3.5" />
                      Participantes visíveis: {publicAttendees.join(', ')}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!registered && openSlots === 0}
                  onClick={() => handleToggleReg(ev)}
                  className={`min-h-[44px] w-full px-4 py-2 rounded-xl text-sm font-medium transition-colors ${
                    registered
                      ? 'border border-[#DDE5E1] dark:border-[#24332D] bg-[#EFF3F1] dark:bg-[#192420]'
                      : 'bg-[#1E6B5C] hover:bg-[#175549] text-white disabled:opacity-50'
                  }`}
                >
                  {registered ? 'Cancelar inscrição' : openSlots === 0 ? 'Vagas esgotadas' : 'Inscrever-se'}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {showCreate && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleCreate}
            className="max-w-lg w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-3"
          >
            <h3 className="text-lg font-semibold">Cadastrar novo encontro</h3>
            <input
              type="text"
              required
              minLength={3}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Título do encontro"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <div className="grid grid-cols-2 gap-3">
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as 'online' | 'presencial')}
                className="min-h-[42px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
              >
                <option value="online">Online</option>
                <option value="presencial">Presencial</option>
              </select>
              <input
                type="number"
                min={1}
                max={1000}
                value={capacity}
                onChange={(e) => setCapacity(Number(e.target.value))}
                placeholder="Vagas"
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <input
              type="text"
              required
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
              placeholder="Data e horário (ex.: 2026-12-22 19:00)"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <input
              type="text"
              required
              value={locationOrLink}
              onChange={(e) => setLocationOrLink(e.target.value)}
              placeholder="Endereço ou instruções de acesso"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <textarea
              required
              rows={3}
              minLength={10}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Descrição do encontro"
              className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#1E6B5C] text-white text-sm font-medium"
              >
                Publicar evento
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
