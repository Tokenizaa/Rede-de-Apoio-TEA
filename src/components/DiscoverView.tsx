import React from 'react';
import { BookOpen, Calendar, Stethoscope, Users } from 'lucide-react';
import { EventsView } from './EventsView';
import { KnowledgeLibrary } from './KnowledgeLibrary';
import { ProfessionalsDirectory } from './ProfessionalsDirectory';
import { SupportGroups } from './SupportGroups';
import type {
  CommunityEvent,
  DiscoverSection,
  EducationalContent,
  ProfessionalProfile,
  PublicProfile,
  SupportGroup,
} from '../types/domain';

interface DiscoverViewProps {
  profile: PublicProfile;
  section: DiscoverSection;
  onChangeSection: (section: DiscoverSection) => void;
  groups: SupportGroup[];
  contents: EducationalContent[];
  favoriteLibIds: Set<string>;
  professionals: ProfessionalProfile[];
  events: CommunityEvent[];
  onOpenGroupChat: (conversationId: string) => void;
}

const SECTION_ITEMS: Array<{
  id: DiscoverSection;
  label: string;
  helper: string;
  icon: React.ReactNode;
}> = [
  {
    id: 'groups',
    label: 'Grupos',
    helper: 'Encontrar um grupo',
    icon: <Users className="w-4 h-4" />,
  },
  {
    id: 'library',
    label: 'Biblioteca',
    helper: 'Buscar informação',
    icon: <BookOpen className="w-4 h-4" />,
  },
  {
    id: 'professionals',
    label: 'Profissionais',
    helper: 'Conhecer profissionais',
    icon: <Stethoscope className="w-4 h-4" />,
  },
  {
    id: 'events',
    label: 'Eventos',
    helper: 'Eventos e encontros',
    icon: <Calendar className="w-4 h-4" />,
  },
];

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  profile,
  section,
  onChangeSection,
  groups,
  contents,
  favoriteLibIds,
  professionals,
  events,
  onOpenGroupChat,
}) => {
  return (
    <div className="space-y-6">
      {/* Clean single-line segmented switcher */}
      <div
        role="tablist"
        aria-label="Seções de descoberta"
        className="flex items-center gap-2 overflow-x-auto pb-1"
      >
        {SECTION_ITEMS.map((item) => {
          const active = section === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChangeSection(item.id)}
              className={`min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? 'bg-[#1E6B5C] text-white'
                  : 'bg-white dark:bg-[#141D1A] border border-[#DDE5E1] dark:border-[#24332D] text-[#4A5A54] dark:text-[#A3B5AE] hover:text-[#14201C] dark:hover:text-[#EDF2EF]'
              }`}
            >
              {item.icon}
              <span>{item.helper}</span>
            </button>
          );
        })}
      </div>

      {section === 'groups' && (
        <SupportGroups profile={profile} groups={groups} onOpenGroupChat={onOpenGroupChat} />
      )}
      {section === 'library' && (
        <KnowledgeLibrary profile={profile} contents={contents} favoriteIds={favoriteLibIds} />
      )}
      {section === 'professionals' && (
        <ProfessionalsDirectory profile={profile} professionals={professionals} />
      )}
      {section === 'events' && <EventsView profile={profile} events={events} />}
    </div>
  );
};
