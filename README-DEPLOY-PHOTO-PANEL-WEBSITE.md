# Medicine Photo Panel + Website Photo Fix
Root cause: publish snapshot payload dropped photoUrl, so uploaded
medicine photos never reached public stock cards (initials tile stayed).
Fix: payload keeps validated photoUrl; photo save/remove auto-refreshes
the published snapshot when stock is already public; professional compact
photo panel (56px thumb, dashed initials placeholder, pill actions, spinner).
No migration. Retest: Drug Database photo -> Pharmacy Public Page stock
preview / public page card shows photo; Website Builder Push Live refreshes
the /s/ website card. No-photo medicines keep premium initials tile.
