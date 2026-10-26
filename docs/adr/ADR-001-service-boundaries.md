# ADR-001: V1 service boundaries

- **Status:** Proposed baseline
- **Decision:** Use five backend deployables: Core Domain, Notification & Escalation, PM Scheduler, CBM, and PdM. Keep Identity & Access as an isolated module inside Core for V1.
- **Rationale:** Preserve the company's sibling-service repository convention while avoiding a separate identity deployment before there is a product requirement for centralized identity.
- **Consequences:** Core owns Work Requests and Work Orders. PM/CBM/PdM request Work Order creation through an explicit API/event contract. Services may share a PostgreSQL server process, but they must respect logical ownership and must not write one another's tables.
- **Revisit when:** Central SSO/LDAP, shared identity across products, service scale/availability constraints or a contractual deployment boundary justifies identity extraction.
