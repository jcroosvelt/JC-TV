import { Contact, Page, churchInfo } from "../legal";
export const dynamic = "force-dynamic";
export const metadata = { title: "Conditions d’utilisation" };

export default async function Conditions() {
  const i = await churchInfo();
  return (
    <Page title="Conditions d’utilisation" name={i.name}>
      <p>En créant un compte ou en utilisant l’application de <strong>{i.name}</strong>, vous acceptez les règles ci-dessous.</p>
      <h2>Respect de la communauté</h2>
      <ul>
        <li>Vos demandes de prière, commentaires et messages doivent rester respectueux, bienveillants et conformes à la vie de l’église.</li>
        <li>Sont interdits : insultes, harcèlement, propos haineux ou diffamatoires, contenus violents ou indécents, publicité, usurpation d’identité, partage des données personnelles d’autrui sans son accord.</li>
        <li>Choisissez un pseudo qui ne trompe personne et qui n’est pas offensant.</li>
      </ul>
      <h2>Modération</h2>
      <p>L’équipe de l’église peut retirer un contenu, bloquer ou suspendre un compte en cas d’abus. Vous pouvez signaler un contenu depuis l’application.</p>
      <h2>Votre compte</h2>
      <p>Vous êtes responsable de la confidentialité de votre mot de passe. Les informations que vous donnez doivent être exactes. Vous pouvez demander la suppression de votre compte à tout moment (voir <a href="/suppression-compte">Suppression de compte</a>).</p>
      <h2>Contenus de l’église</h2>
      <p>Les textes, images, lectures et prières proposés dans l’application sont destinés à votre usage personnel et à la prière. Les textes liturgiques appartiennent à leurs titulaires (notamment l’AELF) ; ne les réutilisez pas à des fins commerciales.</p>
      <h2>Disponibilité</h2>
      <p>L’application est fournie sans garantie de disponibilité permanente. Elle ne remplace ni un accompagnement pastoral, ni un service d’urgence : en cas de danger, contactez les secours.</p>
      <h2>Données personnelles</h2>
      <p>Voir notre <a href="/confidentialite">politique de confidentialité</a>.</p>
      <Contact i={i} />
    </Page>
  );
}
