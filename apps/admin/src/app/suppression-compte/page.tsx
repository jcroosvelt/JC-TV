import { Contact, Page, churchInfo } from "../legal";
export const dynamic = "force-dynamic";
export const metadata = { title: "Suppression de compte" };

export default async function Suppression() {
  const i = await churchInfo();
  return (
    <Page title="Suppression de compte et de données" name={i.name}>
      <h2>Depuis l’application</h2>
      <ol>
        <li>Ouvrez l’onglet <strong>Profil</strong>.</li>
        <li>Touchez <strong>« Demander la suppression de mon compte »</strong> et confirmez.</li>
      </ol>
      <p>Votre demande est transmise à l’équipe de {i.name}, qui la traite. Vos données personnelles sont alors supprimées ou anonymisées : votre nom, votre e-mail et votre mot de passe sont effacés ; vos demandes de prière, demandes pastorales, inscriptions et sessions sont supprimées.</p>
      <h2>Sans l’application</h2>
      <p>Vous ne pouvez plus vous connecter ? Écrivez à l’église depuis l’adresse e-mail de votre compte en demandant la suppression.</p>
      <Contact i={i} />
      <h2>Avant de supprimer</h2>
      <p>Vous pouvez d’abord récupérer vos données : Profil → « Exporter mes données ».</p>
      <p>Pour en savoir plus : <a href="/confidentialite">politique de confidentialité</a>.</p>
    </Page>
  );
}
