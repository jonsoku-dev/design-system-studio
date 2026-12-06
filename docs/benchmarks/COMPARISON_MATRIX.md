# Cross-Library Component Comparison Matrix (v1.0.0)

Generated at: `2026-12-06T12:14:46.808Z`  
Core components (10): Button, Dialog, Input, Select, Tabs, Sheet, Toast, Card, Table, Badge  
Q42 axes (11): apiDesign, sizeScale, variantArchitecture, stateHandling, accessibility, loadingFeedback, iconComposition, responsiveBehavior, extensibility, visualCraft, usageRules

## Purpose-Based Recommendations

| Purpose Track | Recommended Sources | Rationale |
|---|---|---|
| `headless` | headlessui, radix-primitives | Choose headless primitives as the behavioral & accessibility substrate for custom branded design systems. |
| `styled-component` | astryx, material-ui | Choose styled component libraries for broad enterprise component coverage and standardized theming. |
| `source-distribution` | shadcn-ui | Choose source-distribution architecture for AI-assisted customization and zero black-box dependency lock-in. |
| `creative-marketing` | magicui | Use creative libraries selectively for expressive landing surfaces, animations, and signature visual craft. |
| `product-design-system` | seed-design | Study open-source product design systems for end-to-end token architecture, mobile ergonomics, and multi-platform specs while honoring restricted system boundaries. |

## Button

| Library | Category | Supported | API Design | Accessibility | Styling / Variants | Extensibility |
|---|---|---|---|---|---|---|
| Astryx | component | Yes | Direct typed component API (as, className, color, disabled, elevation, isLoading); 7 exported symbol(s). | ARIA: aria-busy, aria-describedby, aria-disabled, aria-expanded, aria-haspopup; Keys: Enter. | Variant tokens (default, destructive, ghost, primary, secondary) via css-variables, stylex. | Extensible via css-variables, stylex. |
| Headless UI | headless | Yes | Polymorphic / slot-capable API (disabled); 3 exported symbol(s). | Relies on native semantic HTML element accessibility. | Styled via component props. | Extensible via props and wrapper composition. |
| LINE Design System | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |
| Magic UI | creative | Yes | Polymorphic / slot-capable API (asChild, className, disabled, duration, invalid, radius); 6 exported symbol(s). | ARIA: aria-hidden, aria-invalid; Keys: native. | Variant tokens (default, outline) via css-variables, cva, data-attributes, motion, tailwind-utilities. | High — Radix-style asChild Slot delegation + data-state attributes. |
| MUI Material UI | component | Yes | Polymorphic / slot-capable API (as, className, color, disabled, duration, endIcon); 15 exported symbol(s). | ARIA: aria-disabled, aria-labelledby, role=progressbar; Keys: native. | Variant tokens (contained, outlined, text) via css-variables, styled-engine, sx-prop. | High — structured slots/slotProps & theme overrides. |
| Radix UI Primitives | headless | No | Not shipped as a standalone core headless component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| SEED Design (Karrot / Daangn) | product | Yes | Direct typed component API (className, color, disabled, loading, size, tone); 5 exported symbol(s). | ARIA: aria-label, aria-labelledby; Keys: native. | Variant tokens (brandSolid, neutralSolid) via css-variables. | Extensible via css-variables. |
| shadcn/ui | source-distribution | Yes | Polymorphic / slot-capable API (asChild, className, disabled, invalid, size, variant); 0 exported symbol(s). | ARIA: aria-components, aria-invalid; Keys: native. | Variant tokens (default, destructive, ghost, link, outline, secondary) via cva, data-attributes, tailwind-utilities. | High — Radix-style asChild Slot delegation + data-state attributes. |
| Toss TDS (Apps in Toss) | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |

### Axis Highlights

- **apiDesign**: 6 redistributable library(ies) implement Button (Astryx, Headless UI, Magic UI, MUI Material UI, SEED Design (Karrot / Daangn), shadcn/ui); 4 expose polymorphic/slot delegation.
- **sizeScale**: Explicit size scales detected in Astryx, Magic UI, MUI Material UI, SEED Design (Karrot / Daangn), shadcn/ui.
- **variantArchitecture**: Spans unstyled data-* attributes (Headless), CVA+Tailwind (Source Distribution), recipe tokens (SEED), and themed slot/variant props (MUI/Astryx).
- **stateHandling**: Interactive libraries converge on controlled/uncontrolled synchronization hooks and React context state.
- **accessibility**: Headless and mature component suites lead with explicit ARIA roles, focus scopes, and keyboard navigation tables.
- **loadingFeedback**: Explicit loading feedback signals observed in Astryx, MUI Material UI, SEED Design (Karrot / Daangn).
- **iconComposition**: Balanced split between dedicated startIcon/endIcon props (component suites) and flexible children/Slot composition (headless/source-distribution).
- **responsiveBehavior**: Product and Tailwind-backed systems provide ergonomic mobile/responsive adaptation out of the box.
- **extensibility**: Highest extensibility achieved via asChild/Slot delegation, slotProps, or source-owned Tailwind/CVA templates.
- **visualCraft**: Ranges from intentionally unstyled primitives to polished product recipes and expressive motion effects.
- **usageRules**: Combine headless accessibility contracts with semantic token recipes; never copy restricted product assets.

## Dialog

| Library | Category | Supported | API Design | Accessibility | Styling / Variants | Extensibility |
|---|---|---|---|---|---|---|
| Astryx | component | Yes | Direct typed component API (className, color, dir, isLoading, modal, onOpenChange); 10 exported symbol(s). | ARIA: aria-describedby, aria-hidden, aria-label, aria-labelledby, aria-modal; Keys: native. | Variant tokens (default, ghost) via css-variables, stylex. | Extensible via css-variables, stylex. |
| Headless UI | headless | Yes | Polymorphic / slot-capable API (as, open, slots, value); 9 exported symbol(s). | ARIA: aria-describedby, aria-hidden, aria-labelledby, aria-modal, role=dialog; Keys: Escape. | Variant tokens (default) via typed props. | High — structured slots/slotProps & theme overrides. |
| LINE Design System | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |
| Magic UI | creative | No | Not shipped as a standalone core creative component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| MUI Material UI | component | Yes | Polymorphic / slot-capable API (as, className, elevation, fullWidth, open, slotProps); 10 exported symbol(s). | ARIA: aria-describedby, aria-labelledby, aria-modal, role=dialog, role=none; Keys: native. | Styled via css-variables, styled-engine, sx-prop. | High — structured slots/slotProps & theme overrides. |
| Radix UI Primitives | headless | Yes | Polymorphic / slot-capable API (as, defaultOpen, modal, onChange, onOpenChange, open); 1 exported symbol(s). | ARIA: aria-controls, aria-describedby, aria-expanded, aria-haspopup, aria-hide; Keys: native. | State-driven data-* attribute hooks for consumer variants. | Extensible via data-attributes. |
| SEED Design (Karrot / Daangn) | product | Yes | Polymorphic / slot-capable API (className, defaultOpen, modal, onOpenChange, open, value); 16 exported symbol(s). | ARIA: aria-hidden, aria-hide, aria-modal, role=alertdialog; Keys: native. | Styled via component props. | Extensible via props and wrapper composition. |
| shadcn/ui | source-distribution | Yes | Polymorphic / slot-capable API (className, disabled, size, variant); 0 exported symbol(s). | ARIA: aria-components, role=alertdialog; Keys: native. | Variant tokens (default, ghost, outline) via data-attributes, tailwind-utilities. | Maximum — direct local source ownership and Tailwind/CVA editing. |
| Toss TDS (Apps in Toss) | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |

### Axis Highlights

- **apiDesign**: 6 redistributable library(ies) implement Dialog (Astryx, Headless UI, MUI Material UI, Radix UI Primitives, SEED Design (Karrot / Daangn), shadcn/ui); 5 expose polymorphic/slot delegation.
- **sizeScale**: Explicit size scales detected in shadcn/ui.
- **variantArchitecture**: Spans unstyled data-* attributes (Headless), CVA+Tailwind (Source Distribution), recipe tokens (SEED), and themed slot/variant props (MUI/Astryx).
- **stateHandling**: Interactive libraries converge on controlled/uncontrolled synchronization hooks and React context state.
- **accessibility**: Headless and mature component suites lead with explicit ARIA roles, focus scopes, and keyboard navigation tables.
- **loadingFeedback**: Explicit loading feedback signals observed in Astryx.
- **iconComposition**: Balanced split between dedicated startIcon/endIcon props (component suites) and flexible children/Slot composition (headless/source-distribution).
- **responsiveBehavior**: Product and Tailwind-backed systems provide ergonomic mobile/responsive adaptation out of the box.
- **extensibility**: Highest extensibility achieved via asChild/Slot delegation, slotProps, or source-owned Tailwind/CVA templates.
- **visualCraft**: Ranges from intentionally unstyled primitives to polished product recipes and expressive motion effects.
- **usageRules**: Combine headless accessibility contracts with semantic token recipes; never copy restricted product assets.

## Input

| Library | Category | Supported | API Design | Accessibility | Styling / Variants | Extensibility |
|---|---|---|---|---|---|---|
| Astryx | component | Yes | Direct typed component API (color, disabled, invalid, isLoading, onChange, placeholder); 5 exported symbol(s). | ARIA: aria-busy, aria-describedby, aria-disabled, aria-hidden, aria-invalid; Keys: Enter. | Variant tokens (outline, text) via stylex. | Extensible via stylex. |
| Headless UI | headless | Yes | Polymorphic / slot-capable API (disabled, invalid); 2 exported symbol(s). | ARIA: aria-describedby, aria-invalid, aria-labelledby; Keys: native. | Styled via component props. | Extensible via props and wrapper composition. |
| LINE Design System | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |
| Magic UI | creative | No | Not shipped as a standalone core creative component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| MUI Material UI | component | Yes | Polymorphic / slot-capable API (as, className, color, defaultValue, disabled, duration); 11 exported symbol(s). | ARIA: aria-describedby, aria-invalid, aria-label; Keys: native. | Variant tokens (outlined) via css-variables, styled-engine, sx-prop. | High — structured slots/slotProps & theme overrides. |
| Radix UI Primitives | headless | No | Not shipped as a standalone core headless component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| SEED Design (Karrot / Daangn) | product | Yes | Direct typed component API (className, color, defaultValue, disabled, invalid, onValueChange); 16 exported symbol(s). | ARIA: aria-label, aria-labelledby; Keys: native. | Variant tokens (outline) via typed props. | Extensible via props and wrapper composition. |
| shadcn/ui | source-distribution | Yes | Direct typed component API (className, color, disabled, invalid, placeholder); 0 exported symbol(s). | ARIA: aria-components, aria-invalid; Keys: native. | State-driven data-* attribute hooks for consumer variants. | Maximum — direct local source ownership and Tailwind/CVA editing. |
| Toss TDS (Apps in Toss) | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |

### Axis Highlights

- **apiDesign**: 5 redistributable library(ies) implement Input (Astryx, Headless UI, MUI Material UI, SEED Design (Karrot / Daangn), shadcn/ui); 2 expose polymorphic/slot delegation.
- **sizeScale**: Explicit size scales detected in Astryx, MUI Material UI, SEED Design (Karrot / Daangn).
- **variantArchitecture**: Spans unstyled data-* attributes (Headless), CVA+Tailwind (Source Distribution), recipe tokens (SEED), and themed slot/variant props (MUI/Astryx).
- **stateHandling**: Interactive libraries converge on controlled/uncontrolled synchronization hooks and React context state.
- **accessibility**: Headless and mature component suites lead with explicit ARIA roles, focus scopes, and keyboard navigation tables.
- **loadingFeedback**: Explicit loading feedback signals observed in Astryx.
- **iconComposition**: Balanced split between dedicated startIcon/endIcon props (component suites) and flexible children/Slot composition (headless/source-distribution).
- **responsiveBehavior**: Product and Tailwind-backed systems provide ergonomic mobile/responsive adaptation out of the box.
- **extensibility**: Highest extensibility achieved via asChild/Slot delegation, slotProps, or source-owned Tailwind/CVA templates.
- **visualCraft**: Ranges from intentionally unstyled primitives to polished product recipes and expressive motion effects.
- **usageRules**: Combine headless accessibility contracts with semantic token recipes; never copy restricted product assets.

## Select

| Library | Category | Supported | API Design | Accessibility | Styling / Variants | Extensibility |
|---|---|---|---|---|---|---|
| Astryx | component | Yes | Direct typed component API (color, disabled, invalid, isLoading, onChange, onOpenChange); 8 exported symbol(s). | ARIA: aria-busy, aria-controls, aria-describedby, aria-disabled, aria-expanded; Keys: ArrowDown. | Variant tokens (default, ghost, outline, secondary) via css-variables, stylex. | High — structured slots/slotProps & theme overrides. |
| Headless UI | headless | Yes | Polymorphic / slot-capable API (as, defaultValue, disabled, invalid, modal, onChange); 16 exported symbol(s). | ARIA: aria-activedescendant, aria-autocomplete, aria-checked, aria-controls, aria-describedby; Keys: ArrowDown, ArrowLeft, ArrowRight, ArrowUp, End. | Variant tokens (default) via data-attributes. | High — structured slots/slotProps & theme overrides. |
| LINE Design System | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |
| Magic UI | creative | No | Not shipped as a standalone core creative component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| MUI Material UI | component | Yes | Polymorphic / slot-capable API (MenuProps, as, className, defaultOpen, defaultValue, disabled); 9 exported symbol(s). | Custom Menu/Popover listbox (ARIA: aria-controls, aria-describedby, aria-disabled, aria-expanded, aria-haspopup; Keys: ArrowDown, ArrowUp, Enter) with optional native prop for <select> fallback. | Variant tokens (outlined) via styled-engine, sx-prop. | High — structured slots/slotProps & theme overrides. |
| Radix UI Primitives | headless | Yes | Polymorphic / slot-capable API (as, asChild, className, defaultOpen, defaultValue, dir); 1 exported symbol(s). | ARIA: aria-autocomplete, aria-controls, aria-disabled, aria-expanded, aria-hidden; Keys: ArrowDown, ArrowUp, End, Enter, Home. | Variant tokens (outline) via css-variables, data-attributes. | High — Radix-style asChild Slot delegation + data-state attributes. |
| SEED Design (Karrot / Daangn) | product | Yes | Polymorphic / slot-capable API (className, defaultOpen, defaultValue, disabled, invalid, modal); 16 exported symbol(s). | ARIA: aria-activedescendant, aria-describedby, aria-disabled, aria-invalid, aria-label; Keys: native. | State-driven data-* attribute hooks for consumer variants. | Extensible via data-attributes. |
| shadcn/ui | source-distribution | Yes | Polymorphic / slot-capable API (className, color, disabled, invalid, open, placeholder); 0 exported symbol(s). | ARIA: aria-components, aria-hidden, aria-invalid, aria-label; Keys: Backspace. | Variant tokens (ghost) via css-variables, data-attributes, tailwind-utilities. | Maximum — direct local source ownership and Tailwind/CVA editing. |
| Toss TDS (Apps in Toss) | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |

### Axis Highlights

- **apiDesign**: 6 redistributable library(ies) implement Select (Astryx, Headless UI, MUI Material UI, Radix UI Primitives, SEED Design (Karrot / Daangn), shadcn/ui); 5 expose polymorphic/slot delegation.
- **sizeScale**: Explicit size scales detected in Astryx, SEED Design (Karrot / Daangn), shadcn/ui.
- **variantArchitecture**: Spans unstyled data-* attributes (Headless), CVA+Tailwind (Source Distribution), recipe tokens (SEED), and themed slot/variant props (MUI/Astryx).
- **stateHandling**: Interactive libraries converge on controlled/uncontrolled synchronization hooks and React context state.
- **accessibility**: Headless and mature component suites lead with explicit ARIA roles, focus scopes, and keyboard navigation tables.
- **loadingFeedback**: Explicit loading feedback signals observed in Astryx.
- **iconComposition**: Balanced split between dedicated startIcon/endIcon props (component suites) and flexible children/Slot composition (headless/source-distribution).
- **responsiveBehavior**: Product and Tailwind-backed systems provide ergonomic mobile/responsive adaptation out of the box.
- **extensibility**: Highest extensibility achieved via asChild/Slot delegation, slotProps, or source-owned Tailwind/CVA templates.
- **visualCraft**: Ranges from intentionally unstyled primitives to polished product recipes and expressive motion effects.
- **usageRules**: Combine headless accessibility contracts with semantic token recipes; never copy restricted product assets.

## Tabs

| Library | Category | Supported | API Design | Accessibility | Styling / Variants | Extensibility |
|---|---|---|---|---|---|---|
| Astryx | component | Yes | Direct typed component API (as, className, color, disabled, onChange, size); 2 exported symbol(s). | ARIA: aria-controls, aria-current, aria-disabled, aria-hidden, aria-label; Keys: Tab. | Variant tokens (default) via css-variables, stylex. | Extensible via css-variables, stylex. |
| Headless UI | headless | Yes | Polymorphic / slot-capable API (as, disabled, onChange, orientation, slots, value); 10 exported symbol(s). | ARIA: aria-controls, aria-hidden, aria-labelledby, aria-orientation, aria-selected; Keys: ArrowDown, ArrowLeft, ArrowRight, ArrowUp, End. | Variant tokens (default) via typed props. | High — structured slots/slotProps & theme overrides. |
| LINE Design System | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |
| Magic UI | creative | No | Not shipped as a standalone core creative component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| MUI Material UI | component | Yes | Polymorphic / slot-capable API (className, color, disabled, duration, fullWidth, onChange); 16 exported symbol(s). | ARIA: aria-label, aria-labelledby, aria-orientation, aria-selected, role=tab; Keys: native. | Styled via styled-engine, sx-prop. | High — structured slots/slotProps & theme overrides. |
| Radix UI Primitives | headless | Yes | Polymorphic / slot-capable API (defaultValue, dir, disabled, onChange, onValueChange, orientation); 0 exported symbol(s). | ARIA: aria-controls, aria-labelledby, aria-orientation, aria-selected, role=tab; Keys: Enter. | State-driven data-* attribute hooks for consumer variants. | Extensible via data-attributes. |
| SEED Design (Karrot / Daangn) | product | Yes | Direct typed component API (className, defaultValue, disabled, onValueChange, orientation, value); 16 exported symbol(s). | Relies on native semantic HTML element accessibility. | Styled via component props. | Extensible via props and wrapper composition. |
| shadcn/ui | source-distribution | Yes | Direct typed component API (className, disabled, orientation, variant); 0 exported symbol(s). | ARIA: aria-components, aria-disabled; Keys: native. | Variant tokens (default) via cva, data-attributes, tailwind-utilities. | Maximum — direct local source ownership and Tailwind/CVA editing. |
| Toss TDS (Apps in Toss) | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |

### Axis Highlights

- **apiDesign**: 6 redistributable library(ies) implement Tabs (Astryx, Headless UI, MUI Material UI, Radix UI Primitives, SEED Design (Karrot / Daangn), shadcn/ui); 3 expose polymorphic/slot delegation.
- **sizeScale**: Sizing primarily delegated to consumer tokens or utility classes.
- **variantArchitecture**: Spans unstyled data-* attributes (Headless), CVA+Tailwind (Source Distribution), recipe tokens (SEED), and themed slot/variant props (MUI/Astryx).
- **stateHandling**: Interactive libraries converge on controlled/uncontrolled synchronization hooks and React context state.
- **accessibility**: Headless and mature component suites lead with explicit ARIA roles, focus scopes, and keyboard navigation tables.
- **loadingFeedback**: Explicit loading feedback signals observed in Headless UI.
- **iconComposition**: Balanced split between dedicated startIcon/endIcon props (component suites) and flexible children/Slot composition (headless/source-distribution).
- **responsiveBehavior**: Product and Tailwind-backed systems provide ergonomic mobile/responsive adaptation out of the box.
- **extensibility**: Highest extensibility achieved via asChild/Slot delegation, slotProps, or source-owned Tailwind/CVA templates.
- **visualCraft**: Ranges from intentionally unstyled primitives to polished product recipes and expressive motion effects.
- **usageRules**: Combine headless accessibility contracts with semantic token recipes; never copy restricted product assets.

## Sheet

| Library | Category | Supported | API Design | Accessibility | Styling / Variants | Extensibility |
|---|---|---|---|---|---|---|
| Astryx | component | Yes | Direct typed component API (className, color, duration, modal, onOpenChange, open); 5 exported symbol(s). | ARIA: aria-hidden, aria-label, aria-labelledby, aria-modal, role=alertdialog; Keys: native. | Variant tokens (default, outline) via css-variables, stylex. | Extensible via css-variables, stylex. |
| Headless UI | headless | No | Not shipped as a standalone core headless component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| LINE Design System | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |
| Magic UI | creative | No | Not shipped as a standalone core creative component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| MUI Material UI | component | Yes | Polymorphic / slot-capable API (className, elevation, modal, open, slotProps, slots); 12 exported symbol(s). | ARIA: aria-modal, role=dialog; Keys: native. | Styled via styled-engine, sx-prop. | High — structured slots/slotProps & theme overrides. |
| Radix UI Primitives | headless | No | Not shipped as a standalone core headless component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| SEED Design (Karrot / Daangn) | product | Yes | Polymorphic / slot-capable API (className, dir, disabled, modal, onOpenChange, open); 16 exported symbol(s). | ARIA: aria-describedby, aria-hidden, aria-hide, aria-labelledby, aria-modal; Keys: native. | Variant tokens (brandSolid, ghost, neutralSolid) via data-attributes. | Extensible via data-attributes. |
| shadcn/ui | source-distribution | Yes | Direct typed component API (className, disabled, modal, open, side, size); 0 exported symbol(s). | ARIA: aria-components, aria-hidden; Keys: native. | Variant tokens (ghost, outline) via css-variables, data-attributes, tailwind-utilities. | Maximum — direct local source ownership and Tailwind/CVA editing. |
| Toss TDS (Apps in Toss) | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |

### Axis Highlights

- **apiDesign**: 4 redistributable library(ies) implement Sheet (Astryx, MUI Material UI, SEED Design (Karrot / Daangn), shadcn/ui); 2 expose polymorphic/slot delegation.
- **sizeScale**: Explicit size scales detected in SEED Design (Karrot / Daangn).
- **variantArchitecture**: Spans unstyled data-* attributes (Headless), CVA+Tailwind (Source Distribution), recipe tokens (SEED), and themed slot/variant props (MUI/Astryx).
- **stateHandling**: Interactive libraries converge on controlled/uncontrolled synchronization hooks and React context state.
- **accessibility**: Headless and mature component suites lead with explicit ARIA roles, focus scopes, and keyboard navigation tables.
- **loadingFeedback**: Loading feedback is generally composed via external spinner/aria-busy wrappers.
- **iconComposition**: Balanced split between dedicated startIcon/endIcon props (component suites) and flexible children/Slot composition (headless/source-distribution).
- **responsiveBehavior**: Product and Tailwind-backed systems provide ergonomic mobile/responsive adaptation out of the box.
- **extensibility**: Highest extensibility achieved via asChild/Slot delegation, slotProps, or source-owned Tailwind/CVA templates.
- **visualCraft**: Ranges from intentionally unstyled primitives to polished product recipes and expressive motion effects.
- **usageRules**: Combine headless accessibility contracts with semantic token recipes; never copy restricted product assets.

## Toast

| Library | Category | Supported | API Design | Accessibility | Styling / Variants | Extensibility |
|---|---|---|---|---|---|---|
| Astryx | component | Yes | Direct typed component API (className, color, side, size, variant); 3 exported symbol(s). | ARIA: role=button, role=img, role=link; Keys: native. | Variant tokens (default, ghost) via css-variables, stylex. | Extensible via css-variables, stylex. |
| Headless UI | headless | No | Not shipped as a standalone core headless component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| LINE Design System | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |
| Magic UI | creative | No | Not shipped as a standalone core creative component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| MUI Material UI | component | Yes | Polymorphic / slot-capable API (className, open, slotProps, slots, sx); 11 exported symbol(s). | Relies on native semantic HTML element accessibility. | Styled via styled-engine, sx-prop. | High — structured slots/slotProps & theme overrides. |
| Radix UI Primitives | headless | Yes | Polymorphic / slot-capable API (defaultOpen, duration, onChange, onOpenChange, open); 0 exported symbol(s). | ARIA: aria-label, aria-live, role=region, role=status; Keys: Escape, Tab. | State-driven data-* attribute hooks for consumer variants. | Extensible via data-attributes. |
| SEED Design (Karrot / Daangn) | product | Yes | Direct typed component API (color, duration, size, slots, value, variant); 16 exported symbol(s). | Relies on native semantic HTML element accessibility. | Variant tokens (default, outline) via css-variables, data-attributes. | High — structured slots/slotProps & theme overrides. |
| shadcn/ui | source-distribution | Yes | Direct typed component API (className, loading, size, variant); 0 exported symbol(s). | ARIA: aria-hidden, aria-label; Keys: native. | Variant tokens (ghost, outline) via css-variables, data-attributes, tailwind-utilities. | Maximum — direct local source ownership and Tailwind/CVA editing. |
| Toss TDS (Apps in Toss) | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |

### Axis Highlights

- **apiDesign**: 5 redistributable library(ies) implement Toast (Astryx, MUI Material UI, Radix UI Primitives, SEED Design (Karrot / Daangn), shadcn/ui); 2 expose polymorphic/slot delegation.
- **sizeScale**: Explicit size scales detected in Astryx, shadcn/ui.
- **variantArchitecture**: Spans unstyled data-* attributes (Headless), CVA+Tailwind (Source Distribution), recipe tokens (SEED), and themed slot/variant props (MUI/Astryx).
- **stateHandling**: Interactive libraries converge on controlled/uncontrolled synchronization hooks and React context state.
- **accessibility**: Headless and mature component suites lead with explicit ARIA roles, focus scopes, and keyboard navigation tables.
- **loadingFeedback**: Explicit loading feedback signals observed in Radix UI Primitives, shadcn/ui.
- **iconComposition**: Balanced split between dedicated startIcon/endIcon props (component suites) and flexible children/Slot composition (headless/source-distribution).
- **responsiveBehavior**: Product and Tailwind-backed systems provide ergonomic mobile/responsive adaptation out of the box.
- **extensibility**: Highest extensibility achieved via asChild/Slot delegation, slotProps, or source-owned Tailwind/CVA templates.
- **visualCraft**: Ranges from intentionally unstyled primitives to polished product recipes and expressive motion effects.
- **usageRules**: Combine headless accessibility contracts with semantic token recipes; never copy restricted product assets.

## Card

| Library | Category | Supported | API Design | Accessibility | Styling / Variants | Extensibility |
|---|---|---|---|---|---|---|
| Astryx | component | Yes | Direct typed component API (className, color, disabled, elevation, radius, slots); 7 exported symbol(s). | ARIA: aria-current, aria-describedby, aria-disabled, aria-expanded, aria-label; Keys: native. | Variant tokens (default, link) via css-variables, stylex. | High — structured slots/slotProps & theme overrides. |
| Headless UI | headless | No | Not shipped as a standalone core headless component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| LINE Design System | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |
| Magic UI | creative | Yes | Direct typed component API (as, className); 3 exported symbol(s). | ARIA: aria-hidden; Keys: native. | Styled via css-variables, motion, tailwind-utilities. | Maximum — direct local source ownership and Tailwind/CVA editing. |
| MUI Material UI | component | Yes | Polymorphic / slot-capable API (className, elevation, slots, sx, variant); 4 exported symbol(s). | Relies on native semantic HTML element accessibility. | Variant tokens (outlined) via styled-engine, sx-prop. | High — structured slots/slotProps & theme overrides. |
| Radix UI Primitives | headless | No | Not shipped as a standalone core headless component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| SEED Design (Karrot / Daangn) | product | No | Not shipped as a standalone core product component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| shadcn/ui | source-distribution | Yes | Direct typed component API (className, size); 0 exported symbol(s). | Relies on native semantic HTML element accessibility. | State-driven data-* attribute hooks for consumer variants. | Maximum — direct local source ownership and Tailwind/CVA editing. |
| Toss TDS (Apps in Toss) | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |

### Axis Highlights

- **apiDesign**: 4 redistributable library(ies) implement Card (Astryx, Magic UI, MUI Material UI, shadcn/ui); 1 expose polymorphic/slot delegation.
- **sizeScale**: Explicit size scales detected in shadcn/ui.
- **variantArchitecture**: Spans unstyled data-* attributes (Headless), CVA+Tailwind (Source Distribution), recipe tokens (SEED), and themed slot/variant props (MUI/Astryx).
- **stateHandling**: Interactive libraries converge on controlled/uncontrolled synchronization hooks and React context state.
- **accessibility**: Headless and mature component suites lead with explicit ARIA roles, focus scopes, and keyboard navigation tables.
- **loadingFeedback**: Explicit loading feedback signals observed in Magic UI.
- **iconComposition**: Balanced split between dedicated startIcon/endIcon props (component suites) and flexible children/Slot composition (headless/source-distribution).
- **responsiveBehavior**: Product and Tailwind-backed systems provide ergonomic mobile/responsive adaptation out of the box.
- **extensibility**: Highest extensibility achieved via asChild/Slot delegation, slotProps, or source-owned Tailwind/CVA templates.
- **visualCraft**: Ranges from intentionally unstyled primitives to polished product recipes and expressive motion effects.
- **usageRules**: Combine headless accessibility contracts with semantic token recipes; never copy restricted product assets.

## Table

| Library | Category | Supported | API Design | Accessibility | Styling / Variants | Extensibility |
|---|---|---|---|---|---|---|
| Astryx | component | Yes | Direct typed component API (className, color, size, value, variant); 7 exported symbol(s). | ARIA: aria-label, aria-labelledby, role=group; Keys: native. | Variant tokens (default) via css-variables, stylex. | Extensible via css-variables, stylex. |
| Headless UI | headless | No | Not shipped as a standalone core headless component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| LINE Design System | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |
| Magic UI | creative | No | Not shipped as a standalone core creative component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| MUI Material UI | component | Yes | Polymorphic / slot-capable API (as, className, color, size, slots, sx); 4 exported symbol(s). | Relies on native semantic HTML element accessibility. | Styled via styled-engine, sx-prop. | High — structured slots/slotProps & theme overrides. |
| Radix UI Primitives | headless | No | Not shipped as a standalone core headless component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| SEED Design (Karrot / Daangn) | product | No | Not shipped as a standalone core product component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| shadcn/ui | source-distribution | Yes | Polymorphic / slot-capable API (className, color, defaultValue, disabled, loading, onValueChange); 2 exported symbol(s). | ARIA: aria-components, aria-expanded, aria-label; Keys: native. | Variant tokens (destructive, ghost, link, outline, secondary) via css-variables, data-attributes, tailwind-utilities. | Maximum — direct local source ownership and Tailwind/CVA editing. |
| Toss TDS (Apps in Toss) | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |

### Axis Highlights

- **apiDesign**: 3 redistributable library(ies) implement Table (Astryx, MUI Material UI, shadcn/ui); 2 expose polymorphic/slot delegation.
- **sizeScale**: Explicit size scales detected in Astryx, MUI Material UI, shadcn/ui.
- **variantArchitecture**: Spans unstyled data-* attributes (Headless), CVA+Tailwind (Source Distribution), recipe tokens (SEED), and themed slot/variant props (MUI/Astryx).
- **stateHandling**: Interactive libraries converge on controlled/uncontrolled synchronization hooks and React context state.
- **accessibility**: Headless and mature component suites lead with explicit ARIA roles, focus scopes, and keyboard navigation tables.
- **loadingFeedback**: Explicit loading feedback signals observed in shadcn/ui.
- **iconComposition**: Balanced split between dedicated startIcon/endIcon props (component suites) and flexible children/Slot composition (headless/source-distribution).
- **responsiveBehavior**: Product and Tailwind-backed systems provide ergonomic mobile/responsive adaptation out of the box.
- **extensibility**: Highest extensibility achieved via asChild/Slot delegation, slotProps, or source-owned Tailwind/CVA templates.
- **visualCraft**: Ranges from intentionally unstyled primitives to polished product recipes and expressive motion effects.
- **usageRules**: Combine headless accessibility contracts with semantic token recipes; never copy restricted product assets.

## Badge

| Library | Category | Supported | API Design | Accessibility | Styling / Variants | Extensibility |
|---|---|---|---|---|---|---|
| Astryx | component | Yes | Direct typed component API (className, color, size, slots, variant); 5 exported symbol(s). | Relies on native semantic HTML element accessibility. | Styled via css-variables, stylex. | High — structured slots/slotProps & theme overrides. |
| Headless UI | headless | No | Not shipped as a standalone core headless component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| LINE Design System | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |
| Magic UI | creative | No | Not shipped as a standalone core creative component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| MUI Material UI | component | Yes | Polymorphic / slot-capable API (as, className, color, disabled, duration, size); 16 exported symbol(s). | ARIA: aria-hidden; Keys: Backspace. | Variant tokens (outlined) via css-variables, styled-engine, sx-prop. | High — structured slots/slotProps & theme overrides. |
| Radix UI Primitives | headless | No | Not shipped as a standalone core headless component in analyzed source paths. | N/A | N/A | Compose via primitives or custom recipe. |
| SEED Design (Karrot / Daangn) | product | Yes | Direct typed component API (className, size, value); 16 exported symbol(s). | Relies on native semantic HTML element accessibility. | Styled via component props. | Extensible via props and wrapper composition. |
| shadcn/ui | source-distribution | Yes | Polymorphic / slot-capable API (asChild, className, color, invalid, variant); 0 exported symbol(s). | ARIA: aria-invalid; Keys: native. | Variant tokens (default, destructive, ghost, link, outline, secondary) via cva, data-attributes, tailwind-utilities. | High — Radix-style asChild Slot delegation + data-state attributes. |
| Toss TDS (Apps in Toss) | product | Restricted | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. | Restricted reference-only (PROPRIETARY); no source code or assets extracted. |

### Axis Highlights

- **apiDesign**: 4 redistributable library(ies) implement Badge (Astryx, MUI Material UI, SEED Design (Karrot / Daangn), shadcn/ui); 2 expose polymorphic/slot delegation.
- **sizeScale**: Explicit size scales detected in MUI Material UI.
- **variantArchitecture**: Spans unstyled data-* attributes (Headless), CVA+Tailwind (Source Distribution), recipe tokens (SEED), and themed slot/variant props (MUI/Astryx).
- **stateHandling**: Interactive libraries converge on controlled/uncontrolled synchronization hooks and React context state.
- **accessibility**: Headless and mature component suites lead with explicit ARIA roles, focus scopes, and keyboard navigation tables.
- **loadingFeedback**: Loading feedback is generally composed via external spinner/aria-busy wrappers.
- **iconComposition**: Balanced split between dedicated startIcon/endIcon props (component suites) and flexible children/Slot composition (headless/source-distribution).
- **responsiveBehavior**: Product and Tailwind-backed systems provide ergonomic mobile/responsive adaptation out of the box.
- **extensibility**: Highest extensibility achieved via asChild/Slot delegation, slotProps, or source-owned Tailwind/CVA templates.
- **visualCraft**: Ranges from intentionally unstyled primitives to polished product recipes and expressive motion effects.
- **usageRules**: Combine headless accessibility contracts with semantic token recipes; never copy restricted product assets.
