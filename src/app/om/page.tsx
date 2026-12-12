import Link from "next/link";
import { AppHeader } from "@/components/AppHeader";
import { Mail, ArrowRight } from "lucide-react";

export const metadata = {
  title: "Om MVAI.dk",
  description:
    "Formålet med Miljøvurderingsvejen, brugerfladen, kvalitetssikringen, tilbagemelding på svar og hvordan kildevalget påvirker præcisionen.",
};

export default function AboutPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#F7FAFA]">
      <AppHeader />

      <main className="flex-1 py-10 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-3xl space-y-10">
          <section className="space-y-3">
            <h2 className="text-xl font-bold text-slate-900">Formål</h2>
            <p className="text-sm leading-relaxed text-slate-700">
              Formålet med Miljøvurderingsvejen (MVAI) er at styrke kvaliteten, overblikket og gennemskueligheden i arbejdet med miljøvurderinger. Her kan sagsdokumenter holdes op mod det gældende retsgrundlag, de officielle vejledninger og relevant klagenævnspraksis.
            </p>
            <p className="text-sm leading-relaxed text-slate-700">
              Besvarelsen skrives ud fra uddrag i et bibliotek, som fagpersoner har læst og godkendt. En henvisning bliver stående, når det, sætningen påstår, kan findes i uddraget. Modellen kan stadig finde på noget, kilderne ikke siger. Svaret er derfor et arbejdsgrundlag, som kan åbnes og kontrolleres. Det er ikke en garanti mod opdigtede antagelser, og det træffer ikke afgørelsen.
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-slate-900">Brugerflade</h2>
            <p className="text-sm leading-relaxed text-slate-700">
              Arbejdet på MVAI tilrettelægges i strukturerede sager, hvor brugeren har fuld kontrol over det aktiverede kildegrundlag:
            </p>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
              <li>
                <span className="font-semibold text-slate-900">Sagsdokumenter (som bruger selv uploader):</span> Brugeren kan lægge egne sagsakter på sagen, f.eks. et planudkast, en miljørapport, en afgørelse eller en screeningsansøgning. Én fil kan markeres som <span className="font-semibold text-slate-900">primær</span>. De øvrige supplerer den. Spørgsmål kan også stilles alene ud fra grundmappen og temamapperne.
              </li>
              <li>
                <span className="font-semibold text-slate-900">Grundmappe:</span> Er altid aktiv som det juridiske fundament. Den indeholder miljøvurderingsloven, gældende bekendtgørelser og de overordnede officielle vejledninger.
              </li>
              <li>
                <span className="font-semibold text-slate-900">Temamapper:</span> Gør det muligt at tilkoble fagspecifikke emneområder efter behov — f.eks. Natura 2000, artsbeskyttelse, støj og luft, grundvand eller kyst og landskab. Relevante klagenævnsafgørelser er placeret direkte i de temamapper, de omhandler.
              </li>
              <li>
                <span className="font-semibold text-slate-900">Transparens og kildehenvisninger:</span> Alle besvarelser bygger på det valgte kildekorpus og forsynes med præcise kildehenvisninger. Hvis kildegrundlaget ikke indeholder tilstrækkelige oplysninger til at besvare et spørgsmål, oplyser systemet direkte om dette.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-slate-900">Kvalitetssikring og datasikkerhed</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
              <li>
                <span className="font-semibold text-slate-900">Faglig kuratering:</span> Alle dokumenter i det fælles arkiv er udvalgt og kvalitetssikret af fagpersoner med specialistuddannelse inden for miljøvurdering. Et dokument inkluderes først i grundmappen eller temamapperne, når det er gennemlæst og godkendt.
              </li>
              <li>
                <span className="font-semibold text-slate-900">Fuld fortrolighed:</span> Primære og sekundære dokumenter, som brugeren lægger på en specifik sag, forbliver fortrolige og tilknyttet den enkelte sag. De blandes aldrig ind i det fælles arkiv og anvendes <span className="font-semibold text-slate-900">ikke</span> til at træne AI-modeller. Før en fil vælges, bekræfter brugeren, at dokumentet er anonymiseret, eller at myndigheden har behandlingshjemmel. Programmet advarer, hvis teksten indeholder et CPR-nummer, en e-mailadresse eller et telefonnummer. Kontrollen fanger ikke navne og adresser.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-slate-900">Kildeomfang og præcision</h2>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
              <li>
                <span className="font-semibold text-slate-900">Fokuseret kildevalg:</span> Analysens præcision er højest, når kildegrundlaget er skarpt afgrænset. Grundmappen er altid med. Der kan vælges op til tre temamapper ad gangen, så søgningen holder sig til de fagområder, sagen handler om.
              </li>
              <li>
                <span className="font-semibold text-slate-900">Inddragelse af egne dokumenter:</span> Brugerens egne oprettede dokumenter og producerede notater indgår kun i analysen, når de aktivt er slået til på sagen. Da egne dokumenter har en anden karakter end de officielle retskilder i arkivet, anbefales det at holde kildevalget så præcist som muligt for at opnå de mest entydige analyser.
              </li>
            </ul>
          </section>

          <section className="space-y-3">
            <h2 className="text-xl font-bold text-slate-900">Tilbagemelding</h2>
            <p className="text-sm leading-relaxed text-slate-700">
              Under hvert svar kan brugeren sætte tommel op eller tommel ned. Meldingen sendes til kontakt@mvai.dk og kan sendes, når brugeren er logget ind. Spørgsmålet, svaret og de kilder, svaret henviser til, følger med.
            </p>
            <ul className="list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700">
              <li>
                <span className="font-semibold text-slate-900">Tommel op:</span> Brugeren kan skrive en kort bemærkning. Bemærkningen er valgfri.
              </li>
              <li>
                <span className="font-semibold text-slate-900">Tommel ned:</span> Brugeren vælger én fejl og skriver, hvad svaret skulle have sagt. En kort bemærkning kan tilføjes. Fejlene er:
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  <li>Sætningen stemmer ikke med det uddrag, kilden åbner.</li>
                  <li>Oplysningen står i den uploadede fil, men ikke i de uddrag, svaret bygger på.</li>
                  <li>Den lov, vejledning eller kendelse, svaret skulle bruge, er ikke blandt kilderne.</li>
                </ul>
              </li>
              <li>
                <span className="font-semibold text-slate-900">Kilder, der ikke kom med:</span> Vælger brugeren den sidste fejl, følger de uddrag, som søgningen fandt, men som ikke blev brugt i svaret, med i mailen. Listen vises ikke under svaret.
              </li>
            </ul>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-6 space-y-3">
            <h2 className="text-xl font-bold text-slate-900">Kontakt</h2>
            <p className="text-sm leading-relaxed text-slate-700">
              Spørgsmål til kilder, mapper og brug af MVAI kan sendes til postkassen herunder.
            </p>
            <a href="mailto:kontakt@mvai.dk" className="inline-flex items-center gap-2 text-sm font-semibold text-[#0F382C]">
              <Mail className="w-4 h-4 text-[#2E8B57]" />
              kontakt@mvai.dk
            </a>
          </section>

          <div>
            <Link
              href="/"
              className="inline-flex items-center gap-2 rounded-lg bg-[#0F382C] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#14493a]"
            >
              <span>Tilbage til sagerne</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
