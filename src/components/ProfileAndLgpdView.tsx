import React, { useEffect, useState } from 'react';
import { Bell, Download, Lock, LogOut, Plus, Shield, Trash2, User } from 'lucide-react';
import { authFetch, logOut } from '../lib/firebase';
import {
  addChildPrivateProfile,
  deleteAllMyUserData,
  deleteChildPrivateProfile,
  listMyChildrenProfiles,
  updatePrivatePreferences,
  updatePublicProfile,
} from '../services/firestoreService';
import type { ChildPrivateProfile, PrivateProfile, PublicProfile, UserRole } from '../types/domain';
import { getNotificationSupportStatus, showDeviceNotification } from '../utils/mobileNotifications';

interface ProfileAndLgpdViewProps {
  publicProfile: PublicProfile;
  privateProfile: PrivateProfile;
  role: UserRole;
  onPublicUpdated: (next: PublicProfile) => void;
  onPrivateUpdated: (next: PrivateProfile) => void;
  onSignOut?: () => Promise<void> | void;
}

export const ProfileAndLgpdView: React.FC<ProfileAndLgpdViewProps> = ({
  publicProfile,
  privateProfile,
  role,
  onPublicUpdated,
  onPrivateUpdated,
  onSignOut,
}) => {
  const [displayName, setDisplayName] = useState(publicProfile.displayName);
  const [bio, setBio] = useState(publicProfile.bio ?? '');
  const [city, setCity] = useState(publicProfile.city ?? '');
  const [stateUf, setStateUf] = useState(publicProfile.state ?? '');
  const [presenceVisible, setPresenceVisible] = useState(publicProfile.presenceVisible);
  const [showCity, setShowCity] = useState(publicProfile.showCity);

  const [notifyCommunity, setNotifyCommunity] = useState(privateProfile.notifyCommunity);
  const [notifyMessages, setNotifyMessages] = useState(privateProfile.notifyMessages);
  const [notifyEvents, setNotifyEvents] = useState(privateProfile.notifyEvents);
  const [notifyEditorial, setNotifyEditorial] = useState(privateProfile.notifyEditorial !== false);
  const [notifSupport, setNotifSupport] = useState(() => getNotificationSupportStatus());
  const browserPermission = notifSupport.permission;
  const [testingNotif, setTestingNotif] = useState(false);

  const [childrenList, setChildrenList] = useState<ChildPrivateProfile[]>([]);
  const [childNickname, setChildNickname] = useState('');
  const [childAgeRange, setChildAgeRange] = useState<ChildPrivateProfile['ageRange']>('0-5');
  const [childComm, setChildComm] = useState('');
  const [childFocus, setChildFocus] = useState('');
  const [childSensory, setChildSensory] = useState('');

  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [addingChild, setAddingChild] = useState(false);
  const [deletingChildId, setDeletingChildId] = useState<string | null>(null);
  const [exportingData, setExportingData] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    listMyChildrenProfiles(publicProfile.uid).then(setChildrenList).catch(() => undefined);
  }, [publicProfile.uid]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = displayName.trim();
    if (cleanName.length < 2 || cleanName.length > 80) {
      setStatusMsg({ type: 'error', text: 'O nome de exibição deve ter entre 2 e 80 caracteres.' });
      return;
    }

    setSavingProfile(true);
    setStatusMsg(null);
    try {
      await updatePublicProfile(publicProfile.uid, {
        displayName: cleanName,
        bio: bio.trim().slice(0, 400),
        city: city.trim().slice(0, 80),
        state: stateUf.trim().toUpperCase().slice(0, 40),
        presenceVisible,
        showCity,
      });
      await updatePrivatePreferences(publicProfile.uid, {
        notifyCommunity,
        notifyMessages,
        notifyEvents,
        notifyEditorial,
      });

      onPublicUpdated({
        ...publicProfile,
        displayName: cleanName,
        bio: bio.trim().slice(0, 400),
        city: city.trim().slice(0, 80),
        state: stateUf.trim().toUpperCase().slice(0, 40),
        presenceVisible,
        showCity,
      });
      onPrivateUpdated({
        ...privateProfile,
        notifyCommunity,
        notifyMessages,
        notifyEvents,
        notifyEditorial,
      });
      setStatusMsg({ type: 'success', text: 'Preferências e perfil atualizados com segurança.' });
    } catch (error) {
      setStatusMsg({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível salvar suas alterações agora.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleAddChild = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNick = childNickname.trim();
    if (!cleanNick || cleanNick.length > 60) {
      setStatusMsg({ type: 'error', text: 'Informe um apelido ou inicial com até 60 caracteres.' });
      return;
    }
    setAddingChild(true);
    setStatusMsg(null);
    try {
      await addChildPrivateProfile(publicProfile.uid, {
        nickname: cleanNick,
        ageRange: childAgeRange,
        communicationStyle: childComm.trim().slice(0, 120),
        supportFocus: childFocus.trim().slice(0, 300),
        sensoryNotes: childSensory.trim().slice(0, 400),
      });
      setChildNickname('');
      setChildComm('');
      setChildFocus('');
      setChildSensory('');
      setChildrenList(await listMyChildrenProfiles(publicProfile.uid));
      setStatusMsg({ type: 'success', text: 'Anotação privada salva no caderno da família.' });
    } catch (error) {
      setStatusMsg({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível salvar o registro privado.',
      });
    } finally {
      setAddingChild(false);
    }
  };

  const handleExportData = async () => {
    setExportingData(true);
    setStatusMsg(null);
    try {
      const res = await authFetch('/api/lgpd/export', {
        method: 'POST',
        body: JSON.stringify({
          publicProfile,
          privateProfile,
          childrenPrivateProfiles: childrenList,
          role,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao exportar seus dados.');
      }
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `rede-apoio-tea-dados-${publicProfile.uid.slice(0, 8)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setStatusMsg({ type: 'success', text: 'Arquivo JSON com seus dados exportado com sucesso.' });
    } catch (error) {
      setStatusMsg({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível exportar seus dados agora.',
      });
    } finally {
      setExportingData(false);
    }
  };

  const handleSignOutClick = async () => {
    setSigningOut(true);
    setStatusMsg(null);
    try {
      if (onSignOut) {
        await onSignOut();
      } else {
        await logOut();
      }
    } catch (error) {
      setStatusMsg({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível encerrar a sessão agora.',
      });
      setSigningOut(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeletingAccount(true);
    setStatusMsg(null);
    try {
      await deleteAllMyUserData(publicProfile.uid);
      if (onSignOut) {
        await onSignOut();
      } else {
        await logOut();
      }
    } catch (error) {
      setStatusMsg({
        type: 'error',
        text:
          error instanceof Error
            ? error.message
            : 'Não foi possível concluir a exclusão agora. Tente entrar novamente e repetir.',
      });
    } finally {
      setDeletingAccount(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-semibold">Meu espaço, preferências e privacidade</h2>
          <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
            E-mail verificado: {privateProfile.email} · Todos os campos abaixo são opcionais.
          </p>
        </div>
        <button
          type="button"
          disabled={signingOut}
          onClick={() => void handleSignOutClick()}
          className="min-h-[42px] px-4 py-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-white dark:bg-[#141D1A] text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/30 text-sm font-medium inline-flex items-center gap-2 shrink-0 disabled:opacity-60 transition-colors"
        >
          <LogOut className="w-4 h-4" />
          <span>{signingOut ? 'Saindo...' : 'Sair da conta'}</span>
        </button>
      </div>

      {statusMsg && (
        <div
          className={`p-3 rounded-xl border text-xs ${
            statusMsg.type === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Public Caregiver Profile & Privacy Controls */}
        <form
          onSubmit={handleSaveProfile}
          className="lg:col-span-7 bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-4"
        >
          <div className="flex items-center gap-3">
            <img
              src={publicProfile.avatarUrl || '/src/assets/images/avatar_community_host_1796960603004.jpg'}
              alt={publicProfile.displayName}
              referrerPolicy="no-referrer"
              onError={(e) => {
                e.currentTarget.src = '/src/assets/images/avatar_community_host_1796960603004.jpg';
              }}
              className="w-14 h-14 rounded-full object-cover border border-[#DDE5E1] dark:border-[#24332D]"
            />
            <div>
              <h3 className="text-base font-semibold flex items-center gap-2">
                <User className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
                Perfil na comunidade (opcional)
              </h3>
              <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                Seu e-mail e anotações da família nunca aparecem para outras pessoas.
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="profile-display-name" className="block text-xs font-medium mb-1">
              Nome de exibição <span className="text-red-600">*</span>
            </label>
            <input
              id="profile-display-name"
              type="text"
              required
              autoComplete="name"
              minLength={2}
              maxLength={80}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
          </div>

          <div>
            <label htmlFor="profile-bio" className="block text-xs font-medium mb-1">
              Apresentação breve (opcional)
            </label>
            <textarea
              id="profile-bio"
              rows={3}
              maxLength={400}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Conte apenas o que se sentir confortável em compartilhar..."
              className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
            />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <label htmlFor="profile-city" className="block text-xs font-medium mb-1">
                Cidade (opcional)
              </label>
              <input
                id="profile-city"
                type="text"
                autoComplete="address-level2"
                maxLength={80}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div>
              <label htmlFor="profile-state" className="block text-xs font-medium mb-1">
                UF (opcional)
              </label>
              <input
                id="profile-state"
                type="text"
                autoComplete="address-level1"
                maxLength={2}
                value={stateUf}
                onChange={(e) => setStateUf(e.target.value)}
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm uppercase"
              />
            </div>
          </div>

          <div className="pt-3 border-t border-[#DDE5E1] dark:border-[#24332D] space-y-2.5 text-xs">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={presenceVisible}
                onChange={(e) => setPresenceVisible(e.target.checked)}
              />
              <span>Permitir que outras pessoas me encontrem para iniciar conversa</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={showCity}
                onChange={(e) => setShowCity(e.target.checked)}
              />
              <span>Exibir cidade/UF para outros membros da rede</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyCommunity}
                onChange={(e) => setNotifyCommunity(e.target.checked)}
              />
              <span>Receber notificações de respostas na comunidade</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyMessages}
                onChange={(e) => setNotifyMessages(e.target.checked)}
              />
              <span>Receber avisos de novas mensagens no chat</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyEvents}
                onChange={(e) => setNotifyEvents(e.target.checked)}
              />
              <span>Receber lembretes de eventos inscritos</span>
            </label>
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyEditorial}
                onChange={(e) => setNotifyEditorial(e.target.checked)}
              />
              <span>Receber resumo diário de novos conteúdos publicados pelos agentes</span>
            </label>
          </div>

          <div className="p-3.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold inline-flex items-center gap-1.5">
                <Bell className="w-3.5 h-3.5 text-[#1E6B5C] dark:text-[#4DB69F]" />
                Alertas neste dispositivo
              </span>
              <span className="text-[#4A5A54] dark:text-[#A3B5AE]">
                {browserPermission === 'granted'
                  ? 'Permitidos'
                  : browserPermission === 'denied'
                    ? 'Bloqueados no navegador'
                    : notifSupport.iosNeedsInstall
                      ? 'Instale na tela inicial (iOS)'
                      : browserPermission === 'unsupported'
                        ? 'Navegador sem suporte'
                        : 'Aguardando permissão'}
              </span>
            </div>

            {notifSupport.iosNeedsInstall && (
              <p className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-200">
                No iPhone ou iPad, as notificações exigem adicionar o aplicativo à Tela de Início: toque em <strong>Compartilhar</strong> no Safari e depois em <strong>Adicionar à Tela de Início</strong>.
              </p>
            )}

            {browserPermission === 'default' && (
              <button
                type="button"
                onClick={async () => {
                  if (typeof window !== 'undefined' && 'Notification' in window) {
                    const result = await Notification.requestPermission();
                    setNotifSupport({ ...getNotificationSupportStatus(), permission: result });
                    if (result === 'granted') {
                      setStatusMsg({ type: 'success', text: 'Permissão concedida! Você já pode testar o alerta neste dispositivo.' });
                    }
                  }
                }}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg bg-[#1E6B5C] hover:bg-[#175549] text-white font-medium"
              >
                Ativar avisos neste dispositivo
              </button>
            )}

            {browserPermission === 'granted' && (
              <button
                type="button"
                disabled={testingNotif}
                onClick={async () => {
                  setTestingNotif(true);
                  setStatusMsg(null);
                  const res = await showDeviceNotification({
                    title: 'Stella — Teste de notificação',
                    body: 'Os alertas neste dispositivo estão ativos enquanto o app está aberto.',
                    tag: 'stella-test-notification',
                    data: { targetTab: 'profile' },
                  });
                  setTestingNotif(false);
                  if (res.ok) {
                    setStatusMsg({
                      type: 'success',
                      text:
                        res.via === 'service-worker'
                          ? 'Notificação de teste enviada via Service Worker do celular/navegador.'
                          : 'Notificação de teste exibida pelo navegador.',
                    });
                  } else if ('reason' in res) {
                    setStatusMsg({
                      type: 'error',
                      text:
                        res.reason === 'ios-install-required'
                          ? 'No iPhone/iPad, adicione o app à Tela de Início antes de ativar notificações.'
                          : `Não foi possível exibir o alerta neste dispositivo (${res.message || res.reason}).`,
                    });
                  }
                }}
                className="min-h-[38px] px-3.5 py-1.5 rounded-lg border border-[#1E6B5C] text-[#1E6B5C] dark:text-[#4DB69F] dark:border-[#4DB69F] font-medium hover:bg-[#E7F3F0] dark:hover:bg-[#193029] disabled:opacity-60"
              >
                {testingNotif ? 'Enviando teste...' : 'Testar notificação neste dispositivo'}
              </button>
            )}

            {browserPermission === 'denied' && (
              <p className="text-amber-700 dark:text-amber-300">
                As notificações estão bloqueadas. Para reativar no celular, abra as configurações do navegador ou do site e altere a permissão de <strong>Notificações</strong> para <strong>Permitir</strong>.
              </p>
            )}

            <p className="text-[#6B7B74] dark:text-[#84968F]">
              Os avisos dentro do aplicativo e do navegador usam o Service Worker enquanto a plataforma está aberta (compatível com Android e iOS instalado). O recebimento de notificações push com o aplicativo fechado ainda não está habilitado nem validado nesta versão. Uma chave VAPID isolada não comprova a entrega; esse recurso depende de registro FCM, service worker e teste real de envio e recebimento.
            </p>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="min-h-[44px] px-5 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium disabled:opacity-60"
          >
            {savingProfile ? 'Salvando...' : 'Salvar alterações'}
          </button>
        </form>

        {/* Private Child Context + LGPD Actions */}
        <div className="lg:col-span-5 space-y-5">
          <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-4">
            <div className="space-y-1">
              <h3 className="text-base font-semibold flex items-center gap-2">
                <Lock className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
                Caderno privado da família (opcional)
              </h3>
              <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
                Visível exclusivamente para você no banco de dados. Nunca exibido em grupos, perfis públicos ou enviado a serviços de IA.
              </p>
            </div>

            {childrenList.map((child) => (
              <div
                key={child.id}
                className="p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] flex items-start justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="font-semibold">
                    {child.nickname} · Faixa {child.ageRange} anos
                  </p>
                  {child.communicationStyle && <p>Comunicação: {child.communicationStyle}</p>}
                  {child.supportFocus && <p>Anotação: {child.supportFocus}</p>}
                  {child.sensoryNotes && <p>Sensorial: {child.sensoryNotes}</p>}
                </div>
                <button
                  type="button"
                  disabled={deletingChildId === child.id}
                  onClick={async () => {
                    setDeletingChildId(child.id);
                    setStatusMsg(null);
                    try {
                      await deleteChildPrivateProfile(child.id);
                      setChildrenList((prev) => prev.filter((c) => c.id !== child.id));
                    } catch (error) {
                      setStatusMsg({
                        type: 'error',
                        text: error instanceof Error ? error.message : 'Não foi possível excluir o registro.',
                      });
                    } finally {
                      setDeletingChildId(null);
                    }
                  }}
                  aria-label="Excluir registro privado"
                  className="text-red-600 p-1 disabled:opacity-50"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}

            <form onSubmit={handleAddChild} className="space-y-3 pt-2 border-t border-[#DDE5E1] dark:border-[#24332D]">
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label htmlFor="child-nickname" className="block text-[11px] font-medium mb-1">
                    Apelido ou inicial <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="child-nickname"
                    type="text"
                    required
                    maxLength={60}
                    value={childNickname}
                    onChange={(e) => setChildNickname(e.target.value)}
                    placeholder="Ex.: L. ou Bia"
                    className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="child-age-range" className="block text-[11px] font-medium mb-1">
                    Faixa etária
                  </label>
                  <select
                    id="child-age-range"
                    value={childAgeRange}
                    onChange={(e) => setChildAgeRange(e.target.value as ChildPrivateProfile['ageRange'])}
                    className="w-full min-h-[40px] px-2 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                  >
                    <option value="0-5">0-5 anos</option>
                    <option value="6-12">6-12 anos</option>
                    <option value="13-17">13-17 anos</option>
                    <option value="18+">18+ anos</option>
                  </select>
                </div>
              </div>
              <div>
                <label htmlFor="child-comm" className="block text-[11px] font-medium mb-1">
                  Forma de comunicação (opcional)
                </label>
                <input
                  id="child-comm"
                  type="text"
                  maxLength={120}
                  value={childComm}
                  onChange={(e) => setChildComm(e.target.value)}
                  placeholder="Ex.: verbal, CAA, gestos"
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                />
              </div>
              <div>
                <label htmlFor="child-focus" className="block text-[11px] font-medium mb-1">
                  Anotação privada de conforto ou rotina (opcional)
                </label>
                <input
                  id="child-focus"
                  type="text"
                  maxLength={300}
                  value={childFocus}
                  onChange={(e) => setChildFocus(e.target.value)}
                  placeholder="Ex.: prefere rotina visual pela manhã"
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                />
              </div>
              <div>
                <label htmlFor="child-sensory" className="block text-[11px] font-medium mb-1">
                  Preferências ou sensibilidades sensoriais (opcional)
                </label>
                <input
                  id="child-sensory"
                  type="text"
                  maxLength={400}
                  value={childSensory}
                  onChange={(e) => setChildSensory(e.target.value)}
                  placeholder="Ex.: sensibilidade a ruídos altos"
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={addingChild}
                className="min-h-[38px] px-3.5 py-1.5 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFF3F1] dark:hover:bg-[#192420] disabled:opacity-60"
              >
                <Plus className="w-3.5 h-3.5" />
                {addingChild ? 'Salvando...' : 'Adicionar anotação privada'}
              </button>
            </form>
          </div>

          <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-3">
            <h3 className="text-base font-semibold flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
              Direitos LGPD e Sessão
            </h3>
            <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
              Consentimento registrado na versão {privateProfile.lgpdConsentVersion}. Você tem controle total sobre seus dados.
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={exportingData}
                onClick={handleExportData}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFF3F1] dark:hover:bg-[#192420] disabled:opacity-60"
              >
                <Download className="w-4 h-4" />
                {exportingData ? 'Exportando...' : 'Exportar meus dados (JSON)'}
              </button>
              <button
                type="button"
                disabled={signingOut}
                onClick={() => void handleSignOutClick()}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 text-xs font-medium inline-flex items-center gap-1.5 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-60"
              >
                <LogOut className="w-4 h-4" />
                {signingOut ? 'Saindo...' : 'Encerrar sessão'}
              </button>
            </div>

            <div className="pt-3 border-t border-[#DDE5E1] dark:border-[#24332D]">
              {!confirmDelete ? (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="text-xs font-medium text-red-600 dark:text-red-400 hover:underline"
                >
                  Excluir minha conta e apagar meus registros
                </button>
              ) : (
                <div className="space-y-2 p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900">
                  <p className="text-xs text-red-700 dark:text-red-300">
                    Esta ação remove seu perfil público, privado, anotações da família, favoritos e conversas com a IA permanentemente.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={deletingAccount}
                      onClick={handleDeleteAccount}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium disabled:opacity-60"
                    >
                      {deletingAccount ? 'Excluindo...' : 'Confirmar exclusão definitiva'}
                    </button>
                    <button
                      type="button"
                      disabled={deletingAccount}
                      onClick={() => setConfirmDelete(false)}
                      className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                    >
                      Cancelar
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
