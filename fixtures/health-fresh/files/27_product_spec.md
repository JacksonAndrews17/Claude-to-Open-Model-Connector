# Product specification: Tidemark T3 rain gauge

**Document:** TM-SPEC-003 rev C  
**Author:** Nnamdi Eze  
**Approver:** Solveig Aas  
**Status:** Released for tooling

## 1. Purpose
A wireless tipping bucket rain gauge for allotments, small farms and schools. Reports to the Tidemark hub or any LoRaWAN gateway.

## 2. Key requirements
| ID | Requirement | Target |
|---|---|---|
| R1 | Resolution | 0.2 mm per tip |
| R2 | Accuracy | ±3% up to 50 mm/h |
| R3 | Battery life | 3 years, 2 x AA lithium |
| R4 | Ingress | IP66 for electronics chamber |
| R5 | Operating temp | -20 to +60 °C |
| R6 | Radio range | 1 km line of sight |
| R7 | Unit cost | under €14.50 at 5k |

## 3. Mechanical
Collector diameter 127 mm with a sharp rim. ASA body, UV stabilised. Bird spikes are a separate accessory. Bubble level moulded into the base; three-point mount for an M6 post bracket.

Debris mesh must lift out without tools. Field returns on the T2 were dominated by blocked funnels and spiders.

## 4. Electronics
Reed switch with hardware debounce. Temperature sensor shielded from direct sun. Transmit every 15 minutes, or immediately on the first tip after a dry spell.

## 5. Open issues
1. Magnet supplier lead time is 11 weeks. Alternative from Brightpole Components needs sample testing.
2. Condensation seen in 2 of 30 prototypes; try a vent membrane.
3. Packaging drop test not yet run.

## 6. Certification
CE and UKCA. Radio testing booked at Fjellvik Labs for 17 November.

## 7. Change history
- rev A: first issue
- rev B: battery changed from AAA to AA
- rev C: cost target revised after quote from moulder

Comments to nnamdi.eze@tidemark.example.com by Friday.
