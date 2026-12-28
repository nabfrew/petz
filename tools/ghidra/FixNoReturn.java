// Clear a wrongly inferred "no return" on functions and repair their callers: disassemble the
// fall-through after every call to them and re-derive the containing functions' bodies.
// Args: function entry VAs (hex).  Run by `python tools/ghidra_run.py fixnoreturn`.
//@category Petz
import ghidra.app.cmd.disassemble.DisassembleCommand;
import ghidra.app.cmd.function.CreateFunctionCmd;
import ghidra.app.script.GhidraScript;
import ghidra.program.model.address.Address;
import ghidra.program.model.address.AddressSet;
import ghidra.program.model.listing.Function;
import ghidra.program.model.listing.Instruction;
import ghidra.program.model.symbol.Reference;

import java.util.LinkedHashSet;
import java.util.Set;

public class FixNoReturn extends GhidraScript {
    @Override
    public void run() throws Exception {
        String[] args = getScriptArgs();
        Set<Function> callers = new LinkedHashSet<>();
        for (String a : args) {
            Address entry = toAddr(Long.parseLong(a.replaceFirst("^0[xX]", ""), 16));
            Function f = getFunctionAt(entry);
            if (f == null) { println("no function at " + entry); continue; }
            println(f.getName() + " noReturn was " + f.hasNoReturn());
            f.setNoReturn(false);
            int sites = 0;
            for (Reference r : getReferencesTo(entry)) {
                if (!r.getReferenceType().isCall()) continue;
                Instruction ins = getInstructionAt(r.getFromAddress());
                if (ins == null) continue;
                ins.clearFallThroughOverride();
                ins.setFlowOverride(ghidra.program.model.listing.FlowOverride.NONE);
                Address ft = ins.getMaxAddress().next();
                if (ft != null && getInstructionAt(ft) == null) {
                    new DisassembleCommand(ft, null, true).applyTo(currentProgram, monitor);
                }
                Function c = getFunctionContaining(r.getFromAddress());
                if (c != null) callers.add(c);
                sites++;
            }
            println("  " + sites + " call sites");
        }
        int fixed = 0;
        for (Function c : callers) {
            if (CreateFunctionCmd.fixupFunctionBody(currentProgram, c, monitor)) fixed++;
        }
        println("re-derived " + fixed + " of " + callers.size() + " caller bodies");
    }
}
