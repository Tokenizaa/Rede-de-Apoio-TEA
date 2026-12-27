import React, { useMemo, useState } from 'react';
import { BadgeCheck, Clock, MapPin, Plus, Search, Trash2 } from 'lucide-react';
import {
  deleteOwnProfessionalListing,
  submitProfessionalListing,
} from '../services/firestoreService';
import type { ProfessionalProfile, PublicProfile } from '../types/domain';

interface ProfessionalsDirectoryProps {
  profile: PublicProfile;
  professionals: ProfessionalProfile[];
}

export const ProfessionalsDirectory: React.FC<ProfessionalsDirectoryProps> = ({
  profile,
  professionals,
}) => {
  const [searchText, setSearchText] = useState('');
  const [modeFilter, setModeFilter] = useState<'todos' | 'online' | 'presencial' | 'hibrido'>('todos');
  const [stateFilter, setStateFilter] = useState<string>('todos');
  const [onlyVerified, setOnlyVerified] = useState(false);

  const [showModal, setShowModal] = useState(false);
  const [name, setName] = useState('');
  const [specialty, setSpecialty] = useState('');
  const [councilRegister, setCouncilRegister] = useState('');
  const [description, setDescription] = useState('');
  const [city, setCity] = useState('');
  const [stateUf, setStateUf] = useState('');
  const [serviceModes, setServiceModes] = useState<'online' | 'presencial' | 'hibrido'>('hibrido');
  const [contactInfo, setContactInfo] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const availableStates = useMemo(
    () => Array.from(new Set(professionals.map((p) => p.state.toUpperCase()).filter(Boolean))).sort(),
    [professionals],
  );

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return professionals.filter((p) => {
      if (p.verificationStatus === 'rejected') return false;
      if (onlyVerified && p.verificationStatus !== 'verified') return false;
      if (modeFilter !== 'todos' && p.serviceModes !== modeFilter) return false;
      if (stateFilter !== 'todos' && p.state.toUpperCase() !== stateFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.specialty.toLowerCase().includes(q) ||
        p.city.toLowerCase().includes(q) ||
        p.state.toLowerCase().includes(q)
      );
    });
  }, [professionals, searchText, modeFilter, stateFilter, onlyVerified]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = name.trim();
    const cleanSpecialty = specialty.trim();
    const cleanRegister = councilRegister.trim();
    const cleanDesc = description.trim();
    const cleanCity = city.trim();
    const cleanState = stateUf.trim().toUpperCase();
    const cleanContact = contactInfo.trim();

    setFormError(null);
    if (cleanName.length < 3 || cleanName.length > 120) {
      setFormError('Nome deve ter entre 3 e 120 caracteres.');
      return;
    }
    if (cleanSpecialty.length < 2 || cleanSpecialty.length > 100) {
      setFormError('Especialidade deve ter entre 2 e 100 caracteres.');
      return;
    }
    if (cleanCity.length < 2 || cleanCity.length > 80 || cleanState.length !== 2) {
      setFormError('Informe cidade e UF válidos (sigla com 2 letras).');
      return;
    }
    if (cleanContact.length < 4 || cleanContact.length > 160) {
      setFormError('Informe contato público com 4 a 160 caracteres.');
      return;
    }
    if (cleanDesc.length < 10 || cleanDesc.length > 800) {
      setFormError('Descrição deve ter entre 10 e 800 caracteres.');
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      await submitProfessionalListing({
        name: cleanName,
        specialty: cleanSpecialty,
        councilRegister: cleanRegister ? cleanRegister.slice(0, 60) : undefined,
        description: cleanDesc,
        city: cleanCity,
        state: cleanState,
        serviceModes,
        contactInfo: cleanContact,
        submittedByUid: profile.uid,
      });
      setShowModal(false);
      setName('');
      setSpecialty('');
      setCouncilRegister('');
      setDescription('');
      setCity('');
      setStateUf('');
      setContactInfo('');
      setFeedback({
        type: 'success',
        text: 'Cadastro enviado com status pendente. O selo de Perfil Verificado só é exibido após conferência de registro profissional pela administração.',
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Não foi possível enviar o cadastro agora.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold">Diretório de profissionais e instituições</h2>
          <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
            Nenhum profissional aparece como verificado sem validação documental efetiva da equipe responsável.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowModal(true)}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Cadastrar profissional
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

      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#6B7B74] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder="Buscar por especialidade, cidade, estado ou nome..."
            className="w-full min-h-[44px] pl-10 pr-4 py-2 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
          />
        </div>

        <select
          aria-label="Modalidade de atendimento"
          value={modeFilter}
          onChange={(e) => setModeFilter(e.target.value as typeof modeFilter)}
          className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium"
        >
          <option value="todos">Todas modalidades</option>
          <option value="online">Online</option>
          <option value="presencial">Presencial</option>
          <option value="hibrido">Híbrido</option>
        </select>

        <select
          aria-label="Filtrar por estado"
          value={stateFilter}
          onChange={(e) => setStateFilter(e.target.value)}
          className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium"
        >
          <option value="todos">Todos os estados</option>
          {availableStates.map((uf) => (
            <option key={uf} value={uf}>
              {uf}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={() => setOnlyVerified((v) => !v)}
          className={`min-h-[44px] px-4 py-2 rounded-xl border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap ${
            onlyVerified
              ? 'bg-[#1E6B5C] text-white border-[#1E6B5C]'
              : 'bg-white dark:bg-[#141D1A] border-[#DDE5E1] dark:border-[#24332D]'
          }`}
        >
          <BadgeCheck className="w-4 h-4" />
          Somente verificados
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-8 text-center text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
          Nenhum profissional encontrado para os filtros aplicados.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filtered.map((prof) => (
            <div
              key={prof.id}
              className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-[#6B7B74] dark:text-[#84968F]">
                    {prof.specialty} · {prof.serviceModes}
                  </p>
                  <h3 className="text-base font-semibold mt-0.5">{prof.name}</h3>
                </div>

                {prof.verificationStatus === 'verified' ? (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E6B5C] dark:text-[#4DB69F] whitespace-nowrap">
                    <BadgeCheck className="w-4 h-4" />
                    Perfil verificado
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400 whitespace-nowrap">
                    <Clock className="w-3.5 h-3.5" />
                    Verificação pendente
                  </span>
                )}
              </div>

              {prof.councilRegister && (
                <p className="text-xs font-mono text-[#4A5A54] dark:text-[#A3B5AE]">
                  Registro: {prof.councilRegister}
                </p>
              )}

              <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE] leading-relaxed">
                {prof.description}
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#DDE5E1] dark:border-[#24332D] text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5" />
                  {prof.city}, {prof.state}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-medium text-[#14201C] dark:text-[#EDF2EF]">
                    Contato: {prof.contactInfo}
                  </span>
                  {prof.submittedByUid === profile.uid && (
                    <button
                      type="button"
                      disabled={deletingId === prof.id}
                      onClick={async () => {
                        setDeletingId(prof.id);
                        setFeedback(null);
                        try {
                          await deleteOwnProfessionalListing(prof.id);
                          setFeedback({ type: 'success', text: 'Cadastro removido do diretório.' });
                        } catch (error) {
                          setFeedback({
                            type: 'error',
                            text: error instanceof Error ? error.message : 'Não foi possível remover o cadastro.',
                          });
                        } finally {
                          setDeletingId(null);
                        }
                      }}
                      aria-label="Remover meu cadastro"
                      className="text-red-600 p-1 hover:bg-[#EFF3F1] dark:hover:bg-[#192420] rounded-lg disabled:opacity-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => {
            setShowModal(false);
            setFormError(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="prof-modal-title"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmit}
            className="max-w-lg w-full bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-3.5 max-h-[90vh] overflow-y-auto"
          >
            <h3 id="prof-modal-title" className="text-lg font-semibold">Cadastrar profissional ou instituição</h3>
            <p className="text-xs text-[#4A5A54] dark:text-[#A3B5AE]">
              O cadastro entra como pendente até conferência real de registro pela equipe administrativa.
            </p>
            {formError && (
              <p role="alert" className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
                {formError}
              </p>
            )}
            <div>
              <label htmlFor="prof-name" className="block text-xs font-medium mb-1">
                Nome completo ou instituição <span className="text-red-600">*</span>
              </label>
              <input
                id="prof-name"
                type="text"
                required
                minLength={3}
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Ex.: Clínica Acolher"
                className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="prof-specialty" className="block text-xs font-medium mb-1">
                  Especialidade <span className="text-red-600">*</span>
                </label>
                <input
                  id="prof-specialty"
                  type="text"
                  required
                  minLength={2}
                  maxLength={100}
                  value={specialty}
                  onChange={(e) => setSpecialty(e.target.value)}
                  placeholder="Ex.: Fonoaudiologia"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
              </div>
              <div>
                <label htmlFor="prof-register" className="block text-xs font-medium mb-1">
                  Registro profissional (opcional)
                </label>
                <input
                  id="prof-register"
                  type="text"
                  maxLength={60}
                  value={councilRegister}
                  onChange={(e) => setCouncilRegister(e.target.value)}
                  placeholder="Ex.: CRP/CRM/CRFa"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label htmlFor="prof-city" className="block text-xs font-medium mb-1">
                  Cidade <span className="text-red-600">*</span>
                </label>
                <input
                  id="prof-city"
                  type="text"
                  required
                  autoComplete="address-level2"
                  minLength={2}
                  maxLength={80}
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="Ex.: Belo Horizonte"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
              </div>
              <div>
                <label htmlFor="prof-state" className="block text-xs font-medium mb-1">
                  UF <span className="text-red-600">*</span>
                </label>
                <input
                  id="prof-state"
                  type="text"
                  required
                  autoComplete="address-level1"
                  minLength={2}
                  maxLength={2}
                  value={stateUf}
                  onChange={(e) => setStateUf(e.target.value)}
                  placeholder="MG"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm uppercase"
                />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="prof-mode" className="block text-xs font-medium mb-1">
                  Modalidade
                </label>
                <select
                  id="prof-mode"
                  value={serviceModes}
                  onChange={(e) => setServiceModes(e.target.value as typeof serviceModes)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-xs"
                >
                  <option value="hibrido">Atendimento híbrido</option>
                  <option value="online">Somente online</option>
                  <option value="presencial">Somente presencial</option>
                </select>
              </div>
              <div>
                <label htmlFor="prof-contact" className="block text-xs font-medium mb-1">
                  Contato público <span className="text-red-600">*</span>
                </label>
                <input
                  id="prof-contact"
                  type="text"
                  required
                  minLength={4}
                  maxLength={160}
                  value={contactInfo}
                  onChange={(e) => setContactInfo(e.target.value)}
                  placeholder="Site ou e-mail público"
                  className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
                />
              </div>
            </div>
            <div>
              <label htmlFor="prof-description" className="block text-xs font-medium mb-1">
                Abordagem e público atendido <span className="text-red-600">*</span>
              </label>
              <textarea
                id="prof-description"
                required
                rows={3}
                minLength={10}
                maxLength={800}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Descreva a abordagem e público atendido"
                className="w-full p-3 rounded-xl bg-[#F6F8F7] dark:bg-[#0D1311] border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowModal(false);
                  setFormError(null);
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-sm"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-[#1E6B5C] text-white text-sm font-medium disabled:opacity-60"
              >
                {submitting ? 'Enviando...' : 'Enviar para verificação'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
