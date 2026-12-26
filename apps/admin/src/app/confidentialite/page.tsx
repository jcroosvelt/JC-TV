import { Contact, Page, churchInfo } from "../legal";
export const dynamic = "force-dynamic";
export const metadata = { title: "Politique de confidentialité" };

export default async function Confidentialite() {
  const i = await churchInfo();
  return (
    <Page title="Politique de confidentialité" name={i.name}>
      <p>Cette application est celle de <strong>{i.name}</strong>. L’église est responsable des données collectées. Cette page explique lesquelles, pourquoi, combien de temps, et comment exercer vos droits.</p>
      <h2>Données que nous enregistrons</h2>
      <ul>
        <li><strong>Compte :</strong> adresse e-mail, nom affiché, pseudo (facultatif), mot de passe (conservé sous forme chiffrée irréversible, jamais en clair), langue.</li>
        <li><strong>Ce que vous faites dans l’application :</strong> inscriptions aux événements, demandes de prière et commentaires, messages du chat des directs, demandes pastorales, et, si ces services sont activés, commandes et dons.</li>
        <li><strong>Appareil :</strong> si vous acceptez les notifications, un identifiant technique de votre appareil pour vous les envoyer. L'envoi passe par Firebase (Google) sur l'application Android, et par le service de notification de votre navigateur sur l'application web. L'application Android ne demande le micro qu'à l'équipe de l'église, au moment de lancer un direct radio depuis la gestion, et la caméra et le micro au moment de filmer un direct vidéo. L'image et le son d'un direct vidéo sont transmis par Cloudflare Stream et l'enregistrement y est supprimé après 30 jours.</li>
        <li><strong>Sécurité :</strong> sessions de connexion (appareil, dernière activité) et journal des actions sensibles, sans le contenu de vos messages.</li>
      </ul>
      <p>Nous n’affichons pas de publicité, n’utilisons pas de traceurs publicitaires et ne vendons ni ne louons aucune donnée.</p>
      <h2>Qui voit quoi</h2>
      <ul>
        <li><strong>Demandes de prière partagées :</strong> visibles par tous les membres connectés, sous votre pseudo (ou votre prénom si vous n’avez pas de pseudo). Vous pouvez aussi faire une demande réservée aux prêtres et à l’équipe pastorale, en décochant le partage.</li>
        <li><strong>Demandes pastorales :</strong> confidentielles. Seules les personnes autorisées par l’église les lisent, et chaque consultation est enregistrée.</li>
        <li><strong>Commentaires et chat :</strong> visibles des autres membres ; l’équipe peut retirer un contenu et sanctionner un abus.</li>
      </ul>
      <h2>Pourquoi, et combien de temps</h2>
      <p>Les données servent uniquement à faire fonctionner la vie de l’église dans l’application (accueil, annonces, prière, événements, messages, services demandés). Durées de conservation : demandes de prière 365 jours, demandes pastorales 180 jours ; les autres données restent tant que votre compte existe et sont supprimées ou anonymisées avec lui.</p>
      <h2>Hébergement et prestataires</h2>
      <p>Les données sont hébergées chez des prestataires techniques (serveur applicatif : Vercel ; base de données : Neon), qui les traitent pour notre compte. Les lectures du jour proviennent de l’AELF (aucune donnée personnelle ne lui est transmise).</p>
      <h2>Vos droits</h2>
      <ul>
        <li><strong>Accéder à vos données :</strong> Profil → « Exporter mes données ».</li>
        <li><strong>Corriger :</strong> Profil → « Mon profil » (nom, pseudo, langue).</li>
        <li><strong>Supprimer votre compte :</strong> Profil → « Demander la suppression de mon compte » (voir la page <a href="/suppression-compte">Suppression de compte</a>).</li>
        <li><strong>Question ou réclamation :</strong> écrivez à l’église.</li>
      </ul>
      <Contact i={i} />
    </Page>
  );
}
