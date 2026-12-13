# Task Template (AI-Ready Modularization Checklist)

> Use this template for every implementation task to ensure modular discipline and clear boundaries. Copy this template into PR descriptions and issue tickets.

---

## Task: [Task Name]

**Phase:** [Phase Number]
**Status:** [ ] Not Started | [ ] In Progress | [ ] Complete
**Dependencies:** [List any tasks that must be completed first]

---

## 1. Boundary

> What directories/files are permitted to change?

- **Allowed paths:**
  - `[path/to/directory]`
  - `[path/to/file.ts]`
- **Explicitly forbidden:**
  - `[paths that must NOT be modified]`

---

## 2. API

> What functions, endpoints, or events are exposed?

### Public Exports

| Export | Type | Description |
|--------|------|-------------|
| `functionName` | Function | Brief description |
| `TypeName` | Type | Brief description |

### Breaking Changes

- [ ] No breaking changes
- [ ] Breaking changes (describe below):
  - [Description of breaking change and migration path]

---

## 3. Contract

> What are the input/output schemas and error variants?

### Input Schema

```typescript
// Zod schema or TypeScript type
type InputType = {
  field: string;
  optionalField?: number;
};
```

### Output Schema

```typescript
// Zod schema or TypeScript type
type OutputType = Result<SuccessType, ErrorType>;
```

### Error Variants

| Error Code | HTTP Status | Description | Recovery |
|------------|-------------|-------------|----------|
| `VALIDATION_ERROR` | 400 | Invalid input | Fix input |
| `NOT_FOUND` | 404 | Resource missing | Check ID |

---

## 4. Tests

> What unit/contract/integration tests prove correctness?

### Test Coverage Requirements

- [ ] Unit tests for pure logic (≥80% coverage)
- [ ] Contract tests for API boundaries
- [ ] Integration tests for external dependencies

### Test Files

| File | Type | Coverage |
|------|------|----------|
| `tests/unit/[module].test.ts` | Unit | Core logic |
| `tests/contract/[module].test.ts` | Contract | API schema |
| `tests/integration/[module].test.ts` | Integration | External services |

### Test Scenarios

1. **Happy path:** [Describe expected behavior]
2. **Edge cases:**
   - [Edge case 1]
   - [Edge case 2]
3. **Error scenarios:**
   - [Error scenario 1]
   - [Error scenario 2]

---

## 5. Integration Point

> Where is this module wired into the system?

- **Entry point:** [e.g., tRPC handler, Inngest job, web route]
- **Called by:** [List upstream modules]
- **Calls:** [List downstream dependencies]
- **Events emitted:** [List domain events]
- **Events consumed:** [List events this module handles]

### Dependency Graph

```
[upstream] → [this module] → [downstream]
                ↓
            [side effect]
```

---

## 6. Rollback

> How to safely revert this change?

### Rollback Steps

1. [ ] Revert git commit: `git revert <commit-hash>`
2. [ ] Run migrations down (if applicable): `bun run migrate:down`
3. [ ] Restart services: `docker compose restart [service]`
4. [ ] Verify rollback: [Describe verification steps]

### Data Considerations

- [ ] No data migrations
- [ ] Data migration is reversible
- [ ] Data migration is NOT reversible (requires backup/restore)

### Feature Flag

- [ ] Not applicable
- [ ] Feature flag: `[FLAG_NAME]` - set to `false` to disable

---

## Pre-Implementation Checklist

Before starting work, confirm:

- [ ] Dependencies are completed
- [ ] Boundary is clearly defined
- [ ] Contract schemas are documented
- [ ] Test plan is ready
- [ ] Rollback strategy is viable

---

## Post-Implementation Checklist

Before marking complete:

- [ ] All tests pass (`bun test`)
- [ ] Linting passes (`bun run lint`)
- [ ] Type check passes (`bun run typecheck`)
- [ ] No new console.logs or TODOs
- [ ] Error handling is complete
- [ ] Documentation is updated
- [ ] Breaking changes are documented
- [ ] Rollback has been tested (for critical changes)

---

## Notes

> Additional context, decisions made, or gotchas for future reference.

- [Note 1]
- [Note 2]
