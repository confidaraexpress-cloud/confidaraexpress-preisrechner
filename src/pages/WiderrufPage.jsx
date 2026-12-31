import React from "react";
import { Link } from "react-router-dom";
import { COMPANY_PROFILE } from "../config/companyProfile";

/* Rechtsseite im gemeinsamen Leselayout (Redesign 2026-10): Titel und Stand
   auf dem Canvas, der Text auf EINER ruhigen weißen Fläche (layout.css, .legal-*).

   Seit 2026-12-31 „Hinweise für Geschäftskunden" statt „Widerrufsbelehrung": Die Seite
   belehrt über kein Widerrufsrecht, sondern sagt, warum es keines gibt, und trennt
   Stornierung, Kündigung und Widerruf einer Einwilligung. Die Adresse /widerruf bleibt.
   Fristen und Kosten stehen allein in den AGB; ihre Paragrafennummern fehlen hier mit
   Absicht, damit die Seite bei einer neuen Fassung gültig bleibt. */

const Mail = () => <a href={`mailto:${COMPANY_PROFILE.email}`}>{COMPANY_PROFILE.email}</a>;

export default function WiderrufPage() {
  return (
    <div className="page-with-navbar">
      <div className="legal-wrap">
        <header className="legal-head">
          <h1 className="legal-title">Hinweise für Geschäftskunden</h1>
          <p className="legal-stand">Stand: Dezember 2026</p>
        </header>
        <article className="legal-sheet">

            <div className="legal-section">
              <p className="legal-p">
                ConfidaraExpress ist ein Angebot ausschließlich für Unternehmer. Hier steht, warum es
                kein gesetzliches Widerrufsrecht gibt und wie Sie eine Sendung stornieren, Ihren
                Vertrag kündigen oder eine Einwilligung widerrufen.
              </p>
            </div>

            <div className="legal-section">
              <h2 className="legal-h2">1. Angebot nur für Unternehmer</h2>
              <p className="legal-p">
                ConfidaraExpress richtet sich ausschließlich an Unternehmer im Sinne des § 14 BGB. Das
                ist, wer einen Vertrag in Ausübung seiner gewerblichen oder selbständigen beruflichen
                Tätigkeit schließt. Eine Nutzung durch Verbraucher im Sinne des § 13 BGB ist nicht
                vorgesehen und nicht gestattet.
              </p>
              <p className="legal-p">
                Den Preisrechner können Sie ohne Anmeldung nutzen. Buchen kann nur, wer ein
                freigeschaltetes Geschäftskonto hat.
              </p>
            </div>

            <div className="legal-section">
              <h2 className="legal-h2">2. Kein gesetzliches Widerrufsrecht</h2>
              <p className="legal-p">
                Das gesetzliche Widerrufsrecht (§§ 312g, 355 BGB) gilt für Verbraucher. Verträge über
                ConfidaraExpress schließen wir ausschließlich mit Unternehmern; für sie besteht es
                nicht. Andere gesetzliche Rechte bleiben unberührt.
              </p>
            </div>

            <div className="legal-section">
              <h2 className="legal-h2">3. Prüfung der Geschäftskunden</h2>
              <p className="legal-p">
                Bei der Registrierung fragen wir Firmenname, Ansprechpartner und
                Umsatzsteuer-Identifikationsnummer ab. Wer keine Nummer hat, nennt die Rechtsform und
                den Sitz in Deutschland. Dann prüfen wir vor der Freischaltung, ob Sie Unternehmer
                sind, und fragen bei Bedarf nach einem Nachweis.
              </p>
              <p className="legal-p">
                Sie erklären ausdrücklich, das Konto als Unternehmer anzulegen; diese Erklärung
                speichern wir mit Datum und Uhrzeit. Jedes Konto schalten wir einzeln frei.
              </p>
            </div>

            <div className="legal-section">
              <h2 className="legal-h2">4. Sendung stornieren</h2>
              <p className="legal-p">
                Solange eine Sendung den Status „Gebucht“ oder „Versandlabel bereit“ hat, können Sie im
                Kundenbereich „Stornierung anfragen“ wählen. Sie können uns auch eine E-Mail an{" "}
                <Mail /> schreiben.
              </p>
              <p className="legal-p">
                Die Anfrage ist noch keine Stornierung. Ob sie möglich ist und welche Kosten entstehen,
                regelt der Abschnitt zur Stornierung in unseren{" "}
                <Link to="/agb">Allgemeinen Geschäftsbedingungen</Link>.
              </p>
            </div>

            <div className="legal-section">
              <h2 className="legal-h2">5. Vertrag kündigen</h2>
              <p className="legal-p">
                Mit der Kündigung endet die Nutzung der Plattform insgesamt; eine einzelne Sendung
                stornieren Sie wie unter 4. beschrieben. Die Kündigung ist in Textform möglich, zum
                Beispiel per E-Mail an <Mail />. Fristen und Folgen regelt der Abschnitt zur Kündigung
                in unseren <Link to="/agb">Allgemeinen Geschäftsbedingungen</Link>.
              </p>
            </div>

            <div className="legal-section">
              <h2 className="legal-h2">6. Einwilligung widerrufen</h2>
              <p className="legal-p">
                Haben Sie in die Verarbeitung personenbezogener Daten eingewilligt, können Sie die
                Einwilligung jederzeit für die Zukunft widerrufen, zum Beispiel per E-Mail an <Mail />.
                Die Verarbeitung bis dahin bleibt rechtmäßig. Der Widerruf storniert keine Sendung und
                kündigt keinen Vertrag. Mehr dazu steht in der{" "}
                <Link to="/datenschutz">Datenschutzerklärung</Link>.
              </p>
            </div>

        </article>
      </div>
    </div>
  );
}
