// Make the program's functions exactly those of funcs.csv.  Arg: the file gen_funcs.write_ghidra
// wrote (F start kind purge ranges / I va size / J jmp target).  Run by `ghidra_run.py fixbounds`.
//  1. delete the functions that are not in it, with the names they left on the address
//  2. disassemble every listed instruction that is missing or was decoded from another boundary;
//     give each switch jump its cases; drop call-site overrides of callees that do return
//  3. set every function's body, creating the missing functions (names there are kept)
//@category Petz
import ghidra.app.cmd.disassemble.DisassembleCommand;
import ghidra.app.script.GhidraScript;
import ghidra.program.model.address.*;
import ghidra.program.model.listing.*;
import ghidra.program.model.symbol.*;
import java.io.*;
import java.util.*;

public class FixBounds extends GhidraScript {
    static class Fn { String kind; Integer purge; AddressSet body = new AddressSet(); }

    @Override
    public void run() throws Exception {
        Map<Address, Fn> fns = new TreeMap<>();
        TreeMap<Address, Integer> insns = new TreeMap<>();
        Map<Address, List<Address>> cases = new LinkedHashMap<>();
        try (BufferedReader r = new BufferedReader(new FileReader(getScriptArgs()[0]))) {
            for (String line; (line = r.readLine()) != null;) {
                String[] c = line.split("\t", -1);
                Address a = hex(c[1]);
                if (c[0].equals("F")) {
                    Fn f = new Fn();
                    f.kind = c[2];
                    f.purge = c[3].isEmpty() ? null : Integer.valueOf(c[3]);
                    for (String s : c[4].split(" ")) {
                        int k = s.indexOf('-');
                        f.body.addRange(hex(s.substring(0, k)), hex(s.substring(k + 1)).previous());
                    }
                    fns.put(a, f);
                } else if (c[0].equals("I")) insns.put(a, Integer.valueOf(c[2]));
                else cases.computeIfAbsent(a, x -> new ArrayList<>()).add(hex(c[2]));
            }
        }
        Listing lst = currentProgram.getListing();
        FunctionManager fm = currentProgram.getFunctionManager();
        SymbolTable st = currentProgram.getSymbolTable();
        ReferenceManager rm = currentProgram.getReferenceManager();

        // 1.
        List<Address> bogus = new ArrayList<>();
        for (Function f : fm.getFunctions(true)) if (!fns.containsKey(f.getEntryPoint())) bogus.add(f.getEntryPoint());
        for (Address a : bogus) {
            fm.removeFunction(a);
            for (Symbol s : st.getSymbols(a))
                if (s.getSource() != SourceType.USER_DEFINED && s.getSource() != SourceType.DEFAULT) s.delete();
            if (lst.getComment(CommentType.PLATE, a) != null && st.getPrimarySymbol(a) == null)
                lst.setComment(a, CommentType.PLATE, null);
        }
        println("FixBounds: removed " + bogus.size() + " functions");

        // 2.
        int bad = 0, n = 0;
        List<Address> todo = new ArrayList<>();
        for (Map.Entry<Address, Integer> e : insns.entrySet()) {
            Instruction i = lst.getInstructionAt(e.getKey());
            if (i != null && i.getLength() == e.getValue()) continue;
            todo.add(e.getKey());
            Address last = e.getKey().add(e.getValue() - 1);
            for (CodeUnit u : overlapping(lst, e.getKey(), last))
                if (u instanceof Instruction && !insns.containsKey(u.getMinAddress())) bad++;
            lst.clearCodeUnits(e.getKey(), last, false);
        }
        // instructions left over between the listed ones
        List<Address> stray = new ArrayList<>();
        for (Instruction i : lst.getInstructions(true)) if (!insns.containsKey(i.getMinAddress())) stray.add(i.getMinAddress());
        for (Address a : stray) { Instruction i = lst.getInstructionAt(a); if (i != null) lst.clearCodeUnits(a, i.getMaxAddress(), false); }
        for (Address a : todo) {
            if (monitor.isCancelled()) return;
            if (lst.getInstructionAt(a) == null) {
                Address last = a.add(insns.get(a) - 1);
                new DisassembleCommand(a, new AddressSet(a, last), false).applyTo(currentProgram, monitor);
                if (lst.getInstructionAt(a) == null) println("  cannot disassemble " + a);
            }
        }
        for (Map.Entry<Address, List<Address>> e : cases.entrySet()) {
            Set<Address> have = new HashSet<>();
            for (Reference r : rm.getReferencesFrom(e.getKey())) have.add(r.getToAddress());
            for (Address t : e.getValue())
                if (have.add(t)) { rm.addMemoryReference(e.getKey(), t, RefType.COMPUTED_JUMP, SourceType.ANALYSIS, Reference.MNEMONIC); n++; }
        }
        println("FixBounds: disassembled " + todo.size() + " instructions, cleared " + bad + " off-boundary and "
                + stray.size() + " stray ones, " + n + " switch references");
        // a function with a `ret` returns
        int ret = 0;
        for (Function f : fm.getFunctions(true)) {
            if (f.hasNoReturn() && fns.get(f.getEntryPoint()).purge != null) { f.setNoReturn(false); println("  returns: " + f.getEntryPoint() + " " + f.getName(true)); ret++; }
        }
        int over = 0;
        for (Address a : insns.keySet()) {
            Instruction i = lst.getInstructionAt(a);
            if (i == null || !i.getMnemonicString().startsWith("CALL")     // on a JMP: a tail call
                    || i.getFlowOverride() != FlowOverride.CALL_RETURN && !i.isFallThroughOverridden()) continue;
            boolean noret = false;
            for (Address t : i.getFlows()) {
                Function g = fm.getFunctionAt(t);
                if (g != null && g.hasNoReturn()) noret = true;
            }
            if (!noret) { i.setFlowOverride(FlowOverride.NONE); i.clearFallThroughOverride(); over++; }
        }
        println("FixBounds: " + ret + " functions do return, " + over + " call sites repaired");

        // 3. shrink first: bodies may not overlap while they change
        Set<Address> changed = new HashSet<>();
        for (Map.Entry<Address, Fn> e : fns.entrySet()) {
            Function f = fm.getFunctionAt(e.getKey());
            if (f != null && !f.getBody().equals(e.getValue().body)) {
                changed.add(e.getKey());
                f.setBody(new AddressSet(e.getKey(), e.getKey()));
            }
        }
        int made = 0;
        for (Map.Entry<Address, Fn> e : fns.entrySet()) {
            Address a = e.getKey();
            Fn w = e.getValue();
            Function f = fm.getFunctionAt(a);
            try {
                if (f == null) {
                    Symbol p = st.getPrimarySymbol(a);
                    boolean named = p != null && p.getSource() != SourceType.DEFAULT;
                    f = fm.createFunction(named ? p.getName() : w.kind.equals("eh") ? "Funclet@" + a : null,
                            named ? p.getParentNamespace() : currentProgram.getGlobalNamespace(), a, w.body,
                            named ? p.getSource() : w.kind.equals("eh") ? SourceType.ANALYSIS : SourceType.DEFAULT);
                    made++;
                } else if (changed.contains(a)) f.setBody(w.body);
                else continue;
                if (w.purge != null && !f.isThunk()) f.setStackPurgeSize(w.purge);
            } catch (Exception x) { println("  " + a + ": " + x); }
        }
        println("FixBounds: created " + made + " functions, changed the body of " + changed.size()
                + "; now " + fm.getFunctionCount() + ", listed " + fns.size());
    }

    List<CodeUnit> overlapping(Listing lst, Address a, Address last) {
        List<CodeUnit> out = new ArrayList<>();
        CodeUnit u = lst.getCodeUnitContaining(a);
        while (u != null && u.getMinAddress().compareTo(last) <= 0) {
            out.add(u);
            u = lst.getCodeUnitAfter(u.getMaxAddress());
        }
        return out;
    }

    Address hex(String s) { return toAddr(Long.parseLong(s, 16)); }
}
