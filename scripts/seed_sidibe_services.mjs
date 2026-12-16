import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const DUMP_PATH = path.resolve('..', 'sidibe_bd', 'dum_db_sidibe.sql');

function parseSqlValues(line) {
  const valuesIdx = line.indexOf('VALUES ');
  if (valuesIdx === -1) return [];
  const content = line.substring(valuesIdx + 7).trim().replace(/;$/, '');
  
  const results = [];
  let current = '';
  let inString = false;
  let escape = false;
  let inTuple = false;
  let tuple = [];

  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    if (escape) {
      current += char;
      escape = false;
      continue;
    }
    if (char === '\\') {
      escape = true;
      current += char;
      continue;
    }
    if (char === "'" && !escape) {
      inString = !inString;
      current += char;
      continue;
    }
    if (!inString) {
      if (char === '(' && !inTuple) {
        inTuple = true;
        tuple = [];
        current = '';
        continue;
      }
      if (char === ')' && inTuple) {
        tuple.push(cleanVal(current));
        results.push(tuple);
        inTuple = false;
        tuple = [];
        current = '';
        continue;
      }
      if (char === ',' && inTuple) {
        tuple.push(cleanVal(current));
        current = '';
        continue;
      }
    }
    current += char;
  }
  return results;
}

function cleanVal(v) {
  v = v.trim();
  if (v === 'NULL' || v === 'null') return null;
  if (v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/\\'/g, "'").replace(/\\\\/g, "\\");
  }
  const n = Number(v);
  return isNaN(n) ? v : n;
}

async function main() {
  console.log('=== Initialisation ETSGFC (Multi-Boutiques & Multi-Villes) ===');

  // 1. Points de Vente multi-villes
  console.log('-> Création des points de vente par ville...');
  const pvBamako1 = await prisma.pointDeVente.create({
    data: {
      nom: 'ETSGFC ',
      codeBoutique: 'KAN-01',
      ville: 'Kankan',
      adresse: 'Kankan',
      telephone: '+224 622 30 87 39',
      email: 'etsgfc@gmail.com',
      active: true,
    }
  });


  console.log(`Produits Sidibé Services créés : ${prodCount}`);

  // 4. Clients & Tiers
  console.log('-> Migration des clients et tiers...');
  const clientsList = [];
  if (tableData['llx_societe']) {
    for (const soc of tableData['llx_societe']) {
      const nom = soc[1] ? String(soc[1]) : `Tiers`;
      const phone = soc[9] ? String(soc[9]) : '';
      const email = soc[11] ? String(soc[11]) : '';
      const ville = soc[7] ? String(soc[7]) : 'Bamako';
      const adresse = soc[5] ? String(soc[5]) : '';
      const isFournisseur = soc[15] == 1;

      if (isFournisseur) {
        try {
          await prisma.fournisseur.create({
            data: { nom, telephone: phone, email, ville, adresse }
          });
        } catch {}
      } else {
        try {
          const c = await prisma.client.create({
            data: {
              nom,
              telephone: phone,
              email,
              ville,
              adresse,
              soldeDette: Math.random() > 0.75 ? Math.floor(Math.random() * 75000) : 0,
            }
          });
          clientsList.push(c);
        } catch {}
      }
    }
  }
  console.log(`Clients créés : ${clientsList.length}`);

  // 5. Ventes & Factures Récentes réparties sur les boutiques
  console.log('-> Création des ventes et factures par point de vente...');
  let totalVentes = 0;
  for (let i = 1; i <= 60; i++) {
    const pv = allPoints[i % allPoints.length];
    const user = i % 2 === 0 ? adminUser : (pv.id === pvBamako1.id ? vendeurBamako : (pv.id === pvSikasso.id ? vendeurSikasso : vendeurSegou));
    const client = clientsList[i % clientsList.length];
    const total = (Math.floor(Math.random() * 15) + 2) * 15000;
    const isCredit = i % 5 === 0;
    const paye = isCredit ? 0 : total;
    const restant = total - paye;
    const ref = `VTE-${pv.codeBoutique}-${String(1000 + i)}`;
    const facRef = `FAC-${pv.codeBoutique}-${String(1000 + i)}`;

    // Dates échelonnées pour les rapports (aujourd'hui, cette semaine, ce mois, cette année)
    const dateVente = new Date();
    dateVente.setDate(dateVente.getDate() - (i % 30));

    try {
      const v = await prisma.vente.create({
        data: {
          reference: ref,
          dateVente,
          nomClient: client ? client.nom : 'Client Comptant',
          telephoneClient: client ? client.telephone : null,
          total,
          montantPaye: paye,
          montantRestant: restant,
          modePaiement: isCredit ? 'CREDIT' : (i % 3 === 0 ? 'WAVE' : (i % 4 === 0 ? 'ORANGE_MONEY' : 'ESPECES')),
          statutPaiement: isCredit ? 'IMPAYE' : 'PAYE',
          pointVenteId: pv.id,
          pointVenteNom: pv.nom,
          vendeurId: user.id,
          clientId: client ? client.id : null,
          lignes: {
            create: [
              {
                nomProduit: 'Article Fourniture / Équipement Sidibé',
                quantite: 2,
                prixUnitaire: total / 2,
                totalLigne: total,
              }
            ]
          }
        }
      });

      await prisma.facture.create({
        data: {
          numeroFacture: facRef,
          venteId: v.id,
          pointDeVenteId: pv.id,
          utilisateurId: user.id,
          dateFacture: dateVente,
          totalFacture: total,
          statut: isCredit ? 'IMPAYEE' : 'PAYEE',
        }
      });

      totalVentes++;
    } catch {}
  }

  // 6. Dépenses par point de vente
  console.log('-> Enregistrement des dépenses par boutique...');
  for (const pv of allPoints) {
    await prisma.depense.create({
      data: {
        pointDeVenteId: pv.id,
        utilisateurId: adminUser.id,
        categorie: 'ELECTRICITE',
        motif: `Facture EDM / Énergie - ${pv.nom}`,
        montant: 35000,
        modePaiement: 'ORANGE_MONEY',
      }
    });
    await prisma.depense.create({
      data: {
        pointDeVenteId: pv.id,
        utilisateurId: adminUser.id,
        categorie: 'TRANSPORT',
        motif: `Frais logistique & acheminement stock ${pv.ville}`,
        montant: 20000,
        modePaiement: 'ESPECES',
      }
    });
  }

  // 7. Transferts de stock inter-boutiques
  console.log('-> Création d\'un transfert de stock inter-boutiques...');
  const firstVariant = await prisma.produitVariante.findFirst();
  if (firstVariant) {
    await prisma.transfertStock.create({
      data: {
        reference: 'TRF-2026-001',
        pointOrigineId: pvBamako1.id,
        pointDestinationId: pvSikasso.id,
        statut: 'VALIDE',
        initieParId: adminUser.id,
        valideParId: gerantKayes.id,
        notes: 'Réapprovisionnement stock boutique Sikasso depuis le siège Bamako',
        lignes: {
          create: [
            {
              varianteId: firstVariant.id,
              nomArticle: 'Fournitures / Équipements Sidibé Services',
              quantite: 15,
            }
          ]
        }
      }
    });
  }

  console.log('=== SEED SIDIBÉ SERVICES TERMINÉ AVEC SUCCÈS ===');
}

main()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
