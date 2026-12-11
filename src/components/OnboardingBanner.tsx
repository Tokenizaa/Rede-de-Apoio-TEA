import React, { useState } from 'react';
import { Sparkles, Users, BookOpen, Check, X } from 'lucide-react';
import { COMMUNITY_CATEGORIES, type ActiveTab, type PublicProfile } from '../types/domain';
import { updatePublicProfile } from '../services/firestoreService';

interface OnboardingBannerProps {
  profile: PublicProfile;
  onNavigate: (tab: ActiveTab) => void;
  onProfileUpdated: (next: PublicProfile) => void;
}

export const OnboardingBanner: React.FC<OnboardingBannerProps> = ({
  profile,
  onNavigate,
  onProfileUpdated,
}) => {
  const [selectedInterests, setSelectedInterests] = useState<string[]>(profile.interests ?? []);
  const [saving, setSaving] = useState(false);

  if (profile.onboardingCompleted) return null;

  const toggleInterest = (cat: string) => {
    setSelectedInterests((prev) =>
      prev.includes(cat) ? prev.filter((c) => c !== cat) : prev.length < 6 ? [...prev, cat] : prev,
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await updatePublicProfile(profile.uid, {
        interests: selectedInterests,
        onboardingCompleted: true,
      });
      onProfileUpdated({
        ...profile,
        interests: selectedInterests,
        onboardingCompleted: true,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDismiss = async () => {
    await updatePublicProfile(profile.uid, { onboardingCompleted: true });
    onProfileUpdated({ ...profile, onboardingCompleted: true });
  };

  return (
    <section
      aria-label="Boas-vindas à comunidade"
      className="bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] rounded-2xl p-6 space-y-5"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#1E6B5C] dark:text-[#4DB69F]">
            Primeiros passos · Opcional
          </p>
          <h2 className="text-xl font-semibold text-[#14201C] dark:text-[#EDF2EF]">
            Olá, {profile.displayName}. Escolha o que faz sentido para sua família hoje.
          </h2>
          <p className="text-sm text-[#4A5A54] dark:text-[#A3B5AE]">
            Você não precisa preencher questionários longos nem informar diagnóstico para participar da rede.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Dispensar boas-vindas"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-[#6B7B74] hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-medium text-[#4A5A54] dark:text-[#A3B5AE]">
          Selecione até 6 assuntos de interesse (opcional):
        </p>
        <div className="flex flex-wrap gap-2">
          {COMMUNITY_CATEGORIES.map((cat) => {
            const active = selectedInterests.includes(cat);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => toggleInterest(cat)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#1E6B5C] text-white border-[#1E6B5C]'
                    : 'bg-[#F6F8F7] dark:bg-[#0D1311] text-[#4A5A54] dark:text-[#A3B5AE] border-[#DDE5E1] dark:border-[#24332D] hover:border-[#1E6B5C]'
                }`}
              >
                {active && <Check className="w-3.5 h-3.5 inline mr-1.5" />}
                {cat}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#DDE5E1] dark:border-[#24332D]">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate('groups')}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
          >
            <Users className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
            Explorar grupos de apoio
          </button>
          <button
            type="button"
            onClick={() => onNavigate('chat')}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
          >
            <Sparkles className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
            Conhecer IA e agentes em Mensagens
          </button>
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            className="min-h-[40px] px-3.5 py-2 rounded-xl border border-[#DDE5E1] dark:border-[#24332D] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#EFF3F1] dark:hover:bg-[#192420]"
          >
            <BookOpen className="w-4 h-4 text-[#1E6B5C] dark:text-[#4DB69F]" />
            Completar perfil
          </button>
        </div>

        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="min-h-[44px] px-5 py-2 rounded-xl bg-[#1E6B5C] hover:bg-[#175549] text-white text-sm font-medium transition-colors"
        >
          {saving ? 'Salvando...' : 'Concluir boas-vindas'}
        </button>
      </div>
    </section>
  );
};
