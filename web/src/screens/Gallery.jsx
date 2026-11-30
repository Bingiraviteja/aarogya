// /design: the design system on one page (pictures, kolam states, primitives), for developers and screenshot
// checks. Reachable by URL only: no screen links to it and the demo switcher is hidden here.
import { useRef } from 'react';
import {
  FACT_KINDS, DEPARTMENTS, NEXT_KINDS, GLYPH_NAMES, FactPicture, StoryPicture, STORY_BG, NextPicture,
  JourneyPicture, Glyph, BrandMark, ClinicScene, AmbulancePicture, ClipboardPicture, SentPicture, MedicinePicture,
  StatusPicture, DoctorAvatar, CheckinPicture, Kolam, KolamLabel, KOLAM_STATES, Button, Card, Chip, FactChip, FactCard,
  QuoteCard, TokenBadge, LanguageBadge, ModeBadge, DeptTile, SectionLabel,
} from '../ui/index.js';

const H = ({ children }) => <h2 className="mb-3 mt-10 font-ui text-micro uppercase tracking-[.12em] text-ink-3">{children}</h2>;

export default function Gallery() {
  const level = useRef(0.55);
  const still = new URLSearchParams(location.search).has('still');
  return (
    <div className="world min-h-[100dvh] px-4 pb-24 pt-6">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center gap-3">
          <BrandMark size={40} />
          <h1 className="font-display text-title text-teal-deep">Aarogya design system</h1>
        </header>

        <H>Kolam voice presence · states</H>
        <div className="flex flex-wrap gap-6">
          {KOLAM_STATES.map((s) => (
            <div key={s} className="flex w-[180px] flex-col items-center gap-2">
              <Kolam state={s} levelRef={level} size={150} still={still} />
              <KolamLabel state={s}>{s}</KolamLabel>
            </div>
          ))}
          <div className="flex w-[180px] flex-col items-center gap-2">
            <Kolam variant="seal" size={96} />
            <span className="font-ui text-caption text-ink-3">seal</span>
          </div>
        </div>

        <H>Fact kinds</H>
        <div className="grid grid-cols-4 gap-3 sm:grid-cols-7">
          {FACT_KINDS.map((k) => (
            <div key={k} className="flex flex-col items-center gap-1 font-ui text-caption text-ink-2"><FactPicture kind={k} size={48} />{k}</div>
          ))}
        </div>

        <H>Departments</H>
        <div className="flex flex-wrap gap-3">
          {DEPARTMENTS.map((d) => (
            <div key={d} className="flex items-center gap-2 rounded-lg bg-[#FFFFFF] py-2 pl-2 pr-4 font-ui text-body-sm font-bold text-ink-2"><DeptTile department={d} size={56} />{d}</div>
          ))}
        </div>

        <H>Story · next · journey · status</H>
        <div className="flex flex-wrap items-center gap-4">
          {[1, 2, 3].map((n) => <div key={n} className="h-[82px] w-[104px] overflow-hidden rounded-[22px]" style={{ background: STORY_BG[n] }}><StoryPicture n={n} /></div>)}
          {NEXT_KINDS.map((k) => <NextPicture key={k} kind={k} size={48} />)}
          {[1, 2, 3].map((s) => <span key={s} className="grid h-12 w-12 place-items-center rounded-full bg-teal"><JourneyPicture step={s} /></span>)}
          {['taken', 'missed', 'side_effect', 'worse'].map((s) => <StatusPicture key={s} status={s} />)}
          <ClipboardPicture /><SentPicture /><DoctorAvatar gender="m" /><DoctorAvatar gender="f" /><CheckinPicture className="h-[64px] w-[84px]" />
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-4">
          <div className="h-[200px] w-[280px] overflow-hidden rounded-[30px] shadow-lift"><ClinicScene className="h-full w-full" /></div>
          <AmbulancePicture className="h-[150px] w-[200px]" />
          <MedicinePicture className="h-[90px] w-[120px]" />
        </div>

        <H>Glyphs</H>
        <div className="flex flex-wrap gap-3 text-teal-deep">{GLYPH_NAMES.map((g) => <span key={g} title={g}><Glyph name={g} size={26} /></span>)}</div>

        <H>Primitives</H>
        <div className="grid gap-6 md:grid-cols-2">
          <div className="flex flex-col gap-3">
            <Button icon="check">हाँ, सही है</Button>
            <Button variant="change" size="md" icon="pencil">कुछ बदलना है</Button>
            <div className="flex flex-wrap gap-2"><Button variant="secondary" size="sm" icon="keyboard">Type instead</Button><Button variant="quiet" size="sm" icon="refresh">New conversation</Button></div>
            <Button variant="danger" icon="phone">108 पर कॉल करें</Button>
          </div>
          <Card className="p-3">
            <div className="flex flex-wrap gap-2">
              <FactChip kind="problem" text="पेट में जलन" lang="hi" />
              <FactChip kind="since" text="3 दिन से" lang="hi" />
              <FactChip kind="tried" text="ಆಂಟಾಸಿಡ್‌ನಿಂದ ಸ್ವಲ್ಪ ಆರಾಮ" lang="kn" isNew />
              <FactChip kind="where" text="மேல் வயிறு" lang="ta" />
              <FactChip shimmer />
            </div>
          </Card>
          <div className="grid grid-cols-2 gap-2">
            <FactCard kind="problem" text="Burning in the upper stomach" wide />
            <FactCard kind="since" text="3 days" />
            <FactCard kind="worse" text="After meals" />
          </div>
          <div className="flex flex-col gap-2">
            <QuoteCard text="खाना खाने के बाद जलन और बढ़ जाती है" lang="hi" english="The burning gets worse after eating" />
            <div className="flex flex-wrap items-center gap-2">
              <TokenBadge token="G-014" /><TokenBadge token="G-014" size="md" /><TokenBadge token="U-003" tone="red" />
              <LanguageBadge language="kn-IN" /><LanguageBadge language="ta-IN" size="sm" />
              <ModeBadge mode="in_clinic" /><ModeBadge mode="online" />
              <Chip tone="red" icon="alert">Urgent</Chip><Chip tone="teal">Heard</Chip><Chip tone="mari" size="md">Second opinion</Chip>
            </div>
            <SectionLabel aside="from what the patient said">At a glance</SectionLabel>
          </div>
        </div>
      </div>
    </div>
  );
}
