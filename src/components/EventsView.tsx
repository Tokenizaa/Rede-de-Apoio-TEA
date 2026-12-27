import React, { useEffect, useState } from 'react';
import { Calendar, MapPin, Plus, Users, Video } from 'lucide-react';
import { collection, getDocs, limit, query, where } from 'firebase/firestore';
import { db } from '../lib/firebase';
import {
  createCommunityEvent,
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
  const [busyEventId, setBusyEventId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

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
    setBusyEventId(ev.id);
    setFeedback(null);
    try {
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
      setFeedback({
        type: 'success',
        text: isNowRegistered
          ? `Inscrição confirmada em "${ev.title}".`
          : `Inscrição cancelada em "${ev.title}".`,
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível atualizar sua inscrição agora.',
      });
    } finally {
      setBusyEventId(null);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    const cleanLocation = locationOrLink.trim();
    const cleanStartsAt = startsAt.trim();
    const safeCapacity = Math.min(10000, Math.max(1, Math.trunc(Number(capacity) || 20)));

    setFormError(null);
    if (cleanTitle.length < 3 || cleanTitle.length > 140) {
      setFormError('O título deve ter entre 3 e 140 caracteres.');
      return;
    }
    if (cleanDesc.length < 10 || cleanDesc.length > 1500) {
      setFormError('A descrição deve ter entre 10 e 1500 caracteres.');
      return;
    }
    if (cleanLocation.length < 3 || cleanLocation.length > 300) {
      setFormError('Informe o endereço ou link com 3 a 300 caracteres.');
      return;
    }
    if (cleanStartsAt.length < 10 || cleanStartsAt.length > 40) {
      setFormError('Informe data e horário válidos (ex.: 2026-12-22 19:00).');
      return;
    }

    setCreating(true);
    setFeedback(null);
    try {
      await createCommunityEvent({
        title: cleanTitle,
        description: cleanDesc,
        mode,
        locationOrLink: cleanLocation,
        startsAt: cleanStartsAt,
        capacity: safeCapacity,
        organizerUid: profile.uid,
        organizerName: profile.displayName,
      });
      setShowCreate(false);
      setTitle('');
      setDescription('');
      setLocationOrLink('');
      setFeedback({ type: 'success', text: 'Encontro publicado na agenda da comunidade.' });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível publicar o encontro.',
      });
    } finally {
      setCreating(false);
    }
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

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs ${
            feedback.type === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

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
          const isBusy = busyEventId === ev.id;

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
                  disabled={isBusy || (!registered && openSlots === 0)}
                  onClick={() => handleToggleReg(ev)}
                  className={`min-h-[44px] w-full px-4 py-2 rounded-xl text-sm font-medium transition-colors disabled:opacity-50 ${
                    registered
                      ? 'border border-[#DDE5E1] dark:border-[#24332D] bg-[#EFF3F1] dark:bg-[#192420]'
                      : 'bg-[#1E6B5C] hover:bg-[#175549] text-white'
                  }`}
                >
                  {isBusy
                    ? 'Atualizando...'
                    : registered
                      ? 'Cancelar inscrição'
                      : openSlots === 0
                        ? 'Vagas esgotadas'
                        : 'Inscrever-se'}
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {showCreate && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            setShowCreate(false);
            setFormError(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="event-modal-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleCreate}
            className="max-w-lg w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-3.5 max-h-[90vh] overflow-y-auto"
          >
            <h3 id="event-modal-title" className="text-lg font-semibold">Cadastrar novo encontro</h3>
            {formError && (
              <p role="alert" className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {formError}
              </p>
            )}
            <div>
              <label htmlFor="event-title" className="block text-xs font-medium mb-1">
                Título do encontro <span className="text-red-600">*</span>
              </label>
              <input
                id="event-title"
                type="text"
                required
                minLength={3}
                maxLength={140}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ex.: Roda de conversa sobre PEI escolar"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="event-mode" className="block text-xs font-medium mb-1">
                  Modalidade
                </label>
                <select
                  id="event-mode"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as 'online' | 'presencial')}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                >
                  <option value="online">Online</option>
                  <option value="presencial">Presencial</option>
                </select>
              </div>
              <div>
                <label htmlFor="event-capacity" className="block text-xs font-medium mb-1">
                  Vagas
                </label>
                <input
                  id="event-capacity"
                  type="number"
                  min={1}
                  max={10000}
                  value={capacity}
                  onChange={(e) => setCapacity(Number(e.target.value))}
                  placeholder="30"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
              </div>
            </div>
            <div>
              <label htmlFor="event-starts-at" className="block text-xs font-medium mb-1">
                Data e horário <span className="text-red-600">*</span>
              </label>
              <input
                id="event-starts-at"
                type="text"
                required
                minLength={10}
                maxLength={40}
                value={startsAt}
                onChange={(e) => setStartsAt(e.target.value)}
                placeholder="Ex.: 2026-12-22 19:00"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div>
              <label htmlFor="event-location" className="block text-xs font-medium mb-1">
                Endereço ou instruções de acesso <span className="text-red-600">*</span>
              </label>
              <input
                id="event-location"
                type="text"
                required
                minLength={3}
                maxLength={300}
                value={locationOrLink}
                onChange={(e) => setLocationOrLink(e.target.value)}
                placeholder="Link da sala ou endereço completo"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div>
              <label htmlFor="event-description" className="block text-xs font-medium mb-1">
                Descrição do encontro <span className="text-red-600">*</span>
              </label>
              <textarea
                id="event-description"
                required
                rows={3}
                minLength={10}
                maxLength={1500}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Conte o objetivo e o que será abordado"
                className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowCreate(false);
                  setFormError(null);
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={creating}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#1E6B5C] text-white text-sm font-medium disabled:opacity-60"
              >
                {creating ? 'Publicando...' : 'Publicar evento'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
