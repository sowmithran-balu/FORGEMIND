"""Domain Pack Manager — plugin lifecycle & security/verification routing."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from ..security import ActorContext, Permission, SecurityGovernanceService
from ..truth import AcceptanceCriterion, CheckKind, EngineeringTruthEngine, VerificationReview
from .models import DomainPackManifest, InstalledDomainPack

BUILTIN_DOMAIN_PACKS: dict[str, DomainPackManifest] = {
    "software_engineering": DomainPackManifest(
        pack_id="software_engineering",
        name="Software Engineering",
        version="1.0.0",
        implemented=True,
        supported_project_types=["Node.js", "TypeScript", "Python", "Electron"],
        tools_and_sdks=["git", "node", "npm", "tsc", "vitest", "python", "pytest"],
        supported_versions={"node": ">=20", "python": ">=3.11", "typescript": ">=5.0"},
        required_environment=["Local filesystem workspace", "Git CLI"],
        permissions=["read", "write", "execute"],
        input_schema={"type": "object", "properties": {"workspace_root": {"type": "string"}, "target": {"type": "string"}}},
        output_schema={"type": "object", "properties": {"verification_passed": {"type": "boolean"}, "evidence": {"type": "array"}}},
        available_agents=["architect", "researcher", "developer", "debugger", "tester", "security_reviewer", "critic", "verifier"],
        verification_commands=[["npx", "tsc", "--noEmit"], ["npm", "test"]],
        artifact_types=["diff", "test_report", "build_bundle", "verified_lesson"],
        limitations=["Requires project toolchain binaries installed on host PATH."],
    ),
    "ai_ml": DomainPackManifest(
        pack_id="ai_ml",
        name="AI / Machine Learning",
        version="0.1.0",
        implemented=False,
        supported_project_types=["PyTorch", "LoRA SFT", "scikit-learn", "Eval Suites"],
        tools_and_sdks=["python", "pytest", "torch", "peft", "transformers"],
        supported_versions={"python": ">=3.11"},
        required_environment=["Python .venv", "Optional CUDA GPU runtime"],
        permissions=["read", "write", "execute"],
        input_schema={"type": "object", "properties": {"dataset_ref": {"type": "string"}, "eval_metric": {"type": "string"}}},
        output_schema={"type": "object", "properties": {"metrics": {"type": "object"}}},
        available_agents=["architect", "researcher", "developer", "tester", "verifier"],
        verification_commands=[["pytest"]],
        artifact_types=["eval_report", "model_card", "lora_metrics"],
        limitations=["Declaration stub — unified UI domain runner not wired yet; run lm-from-scratch scripts/tests directly."],
    ),
    "cybersecurity": DomainPackManifest(
        pack_id="cybersecurity",
        name="Cybersecurity",
        version="0.1.0",
        implemented=False,
        supported_project_types=["SAST Audits", "Threat Models", "Dependency Audits"],
        tools_and_sdks=["git", "npm audit", "pip-audit"],
        supported_versions={"python": ">=3.11"},
        required_environment=["Isolated sandbox environment", "Written target authorization"],
        permissions=["read", "execute"],
        input_schema={"type": "object", "properties": {"authorized_target": {"type": "string"}, "isolated_env": {"type": "boolean"}}},
        output_schema={"type": "object", "properties": {"findings": {"type": "array"}}},
        available_agents=["security_reviewer", "critic", "verifier"],
        verification_commands=[],
        artifact_types=["security_audit", "sbom"],
        limitations=["Active testing strictly restricted to explicitly authorized targets and isolated environments."],
        authorization_constraints=["isolated_env==True required", "authorized_target must be explicitly allowlisted"],
    ),
    "iot_embedded": DomainPackManifest(
        pack_id="iot_embedded",
        name="IoT / Embedded Systems",
        version="0.1.0",
        implemented=False,
        supported_project_types=["C/C++ Firmware", "Zephyr", "PlatformIO", "ESP-IDF"],
        tools_and_sdks=["cmake", "gcc-arm-none-eabi", "platformio"],
        supported_versions={"cmake": ">=3.20"},
        required_environment=["Cross-compiler toolchain", "Optional hardware-in-the-loop"],
        permissions=["read", "write", "execute"],
        input_schema={"type": "object", "properties": {"board": {"type": "string"}}},
        output_schema={"type": "object", "properties": {"firmware_elf": {"type": "string"}}},
        available_agents=["architect", "developer", "tester", "verifier"],
        verification_commands=[],
        artifact_types=["firmware_binary", "memory_map"],
        limitations=["Declaration stub — hardware flashing and cross-compiler runners not wired yet."],
    ),
    "robotics": DomainPackManifest(
        pack_id="robotics",
        name="Robotics",
        version="0.1.0",
        implemented=False,
        supported_project_types=["ROS 2", "URDF", "Simulation"],
        tools_and_sdks=["colcon", "ros2", "pytest"],
        supported_versions={"ros2": "humble|jazzy"},
        required_environment=["ROS 2 workspace", "Headless simulator"],
        permissions=["read", "write", "execute"],
        input_schema={"type": "object", "properties": {"ros_distro": {"type": "string"}}},
        output_schema={"type": "object", "properties": {"sim_telemetry": {"type": "object"}}},
        available_agents=["architect", "developer", "tester", "verifier"],
        verification_commands=[],
        artifact_types=["ros_package", "simulation_trace"],
        limitations=["Declaration stub — ROS 2 simulator bridge not wired yet."],
    ),
    "electronics": DomainPackManifest(
        pack_id="electronics",
        name="Electronics",
        version="0.1.0",
        implemented=False,
        supported_project_types=["KiCad Schematics", "SPICE Netlists", "Verilog/RTL"],
        tools_and_sdks=["kicad-cli", "ngspice", "iverilog"],
        supported_versions={"kicad": ">=8.0"},
        required_environment=["EDA CLI tools"],
        permissions=["read", "write", "execute"],
        input_schema={"type": "object", "properties": {"netlist_path": {"type": "string"}}},
        output_schema={"type": "object", "properties": {"erc_drc_report": {"type": "object"}}},
        available_agents=["architect", "researcher", "verifier"],
        verification_commands=[],
        artifact_types=["erc_report", "drc_report", "waveform"],
        limitations=["Declaration stub — EDA/SPICE runners not wired yet."],
    ),
    "cloud_devops": DomainPackManifest(
        pack_id="cloud_devops",
        name="Cloud / DevOps",
        version="0.1.0",
        implemented=False,
        supported_project_types=["Docker", "Terraform", "Kubernetes", "CI Workflows"],
        tools_and_sdks=["docker", "terraform", "kubectl"],
        supported_versions={"terraform": ">=1.6"},
        required_environment=["Container runtime", "Non-production staging credentials"],
        permissions=["read", "write", "execute", "deploy"],
        input_schema={"type": "object", "properties": {"environment": {"type": "string"}}},
        output_schema={"type": "object", "properties": {"plan_diff": {"type": "string"}}},
        available_agents=["architect", "security_reviewer", "critic", "verifier"],
        verification_commands=[],
        artifact_types=["tfplan", "container_sbom"],
        limitations=["Declaration stub — infrastructure apply requires explicit deployment approval."],
    ),
    "data_engineering": DomainPackManifest(
        pack_id="data_engineering",
        name="Data Engineering",
        version="0.1.0",
        implemented=False,
        supported_project_types=["SQL Pipelines", "dbt", "Apache Beam", "Spark"],
        tools_and_sdks=["python", "sqlfluff", "dbt", "pytest"],
        supported_versions={"python": ">=3.11"},
        required_environment=["PostgreSQL / Warehouse sandbox"],
        permissions=["read", "write", "execute"],
        input_schema={"type": "object", "properties": {"schema_target": {"type": "string"}}},
        output_schema={"type": "object", "properties": {"lineage_graph": {"type": "object"}}},
        available_agents=["architect", "developer", "tester", "verifier"],
        verification_commands=[],
        artifact_types=["schema_diff", "data_quality_report"],
        limitations=["Declaration stub — warehouse runners not wired yet."],
    ),
    "blockchain": DomainPackManifest(
        pack_id="blockchain",
        name="Blockchain",
        version="0.1.0",
        implemented=False,
        supported_project_types=["Solidity", "Foundry", "Anchor/Rust"],
        tools_and_sdks=["forge", "cast", "slither"],
        supported_versions={"solidity": ">=0.8.20"},
        required_environment=["Local ephemeral chain fork only"],
        permissions=["read", "write", "execute"],
        input_schema={"type": "object", "properties": {"chain_fork": {"type": "string"}}},
        output_schema={"type": "object", "properties": {"invariant_results": {"type": "object"}}},
        available_agents=["developer", "security_reviewer", "critic", "verifier"],
        verification_commands=[],
        artifact_types=["gas_report", "invariant_trace"],
        limitations=["Declaration stub — mainnet broadcast prohibited; local fork testing only."],
    ),
    "scientific_computing": DomainPackManifest(
        pack_id="scientific_computing",
        name="Scientific Computing",
        version="0.1.0",
        implemented=False,
        supported_project_types=["NumPy/SciPy", "Numerical Solvers", "Reproducible Pipelines"],
        tools_and_sdks=["python", "numpy", "scipy", "pytest"],
        supported_versions={"python": ">=3.11"},
        required_environment=["Pinned seed & dependency lockfile"],
        permissions=["read", "write", "execute"],
        input_schema={"type": "object", "properties": {"seed": {"type": "integer"}}},
        output_schema={"type": "object", "properties": {"convergence_metrics": {"type": "object"}}},
        available_agents=["researcher", "developer", "tester", "verifier"],
        verification_commands=[["pytest"]],
        artifact_types=["numerical_benchmark", "reproducibility_manifest"],
        limitations=["Declaration stub — HPC cluster dispatch not wired yet."],
    ),
}


class DomainPackManager:
    """Lifecycle manager for engineering domain packs with governance & truth routing."""

    def __init__(
        self,
        security: SecurityGovernanceService,
        truth_engine: EngineeringTruthEngine,
    ) -> None:
        self.security = security
        self.truth = truth_engine
        self._catalog: dict[str, DomainPackManifest] = dict(BUILTIN_DOMAIN_PACKS)
        self._installed: dict[str, InstalledDomainPack] = {
            "software_engineering": InstalledDomainPack(
                pack_id="software_engineering",
                version=BUILTIN_DOMAIN_PACKS["software_engineering"].version,
                enabled=True,
                config={"default": True},
            )
        }

    def list_catalog(self) -> list[DomainPackManifest]:
        return list(self._catalog.values())

    def list_installed(self) -> list[InstalledDomainPack]:
        return list(self._installed.values())

    def install(self, actor: ActorContext, pack_id: str, config: dict[str, Any] | None = None) -> InstalledDomainPack:
        decision = self.security.authorize(
            actor, Permission.WRITE, action="domain_pack:install", resource=pack_id
        )
        if not decision.allowed:
            raise PermissionError(decision.reason)
        if pack_id not in self._catalog:
            raise KeyError(f"Unknown domain pack '{pack_id}'")
        manifest = self._catalog[pack_id]
        inst = InstalledDomainPack(
            pack_id=pack_id,
            version=manifest.version,
            enabled=True,
            config=config or {},
        )
        self._installed[pack_id] = inst
        return inst

    def configure(self, actor: ActorContext, pack_id: str, config: dict[str, Any]) -> InstalledDomainPack:
        decision = self.security.authorize(
            actor, Permission.WRITE, action="domain_pack:configure", resource=pack_id
        )
        if not decision.allowed:
            raise PermissionError(decision.reason)
        if pack_id not in self._installed:
            raise KeyError(f"Domain pack '{pack_id}' is not installed")
        inst = self._installed[pack_id]
        inst.config.update(config)
        inst.updated_at = datetime.now(timezone.utc).isoformat()
        return inst

    def update(self, actor: ActorContext, pack_id: str, version: str) -> InstalledDomainPack:
        decision = self.security.authorize(
            actor, Permission.WRITE, action="domain_pack:update", resource=pack_id
        )
        if not decision.allowed:
            raise PermissionError(decision.reason)
        if pack_id not in self._installed:
            raise KeyError(f"Domain pack '{pack_id}' is not installed")
        inst = self._installed[pack_id]
        inst.version = version
        inst.updated_at = datetime.now(timezone.utc).isoformat()
        return inst

    def remove(self, actor: ActorContext, pack_id: str) -> bool:
        decision = self.security.authorize(
            actor, Permission.WRITE, action="domain_pack:remove", resource=pack_id
        )
        if not decision.allowed:
            raise PermissionError(decision.reason)
        return self._installed.pop(pack_id, None) is not None

    def execute_domain_verification(
        self,
        actor: ActorContext,
        pack_id: str,
        project_id: str,
        workspace_root: str,
        isolated_env: bool = False,
        authorized_target: str | None = None,
    ) -> VerificationReview:
        if pack_id not in self._installed:
            raise KeyError(f"Domain pack '{pack_id}' is not installed")
        manifest = self._catalog[pack_id]
        if pack_id == "cybersecurity":
            if not isolated_env or not authorized_target:
                raise PermissionError(
                    "Cybersecurity actions are restricted to explicitly authorized targets and isolated environments."
                )
        if not manifest.implemented:
            raise NotImplementedError(f"Domain pack '{pack_id}' is a declaration stub and not yet implemented.")

        decision = self.security.authorize(
            actor, Permission.EXECUTE, action="domain_pack:verify", resource=workspace_root
        )
        if not decision.allowed:
            raise PermissionError(decision.reason)

        criteria = [
            AcceptanceCriterion(
                criterion_id=f"{pack_id}-cmd-{idx}",
                description=f"{manifest.name} check: {' '.join(cmd)}",
                check_kind=CheckKind.UNIT_TEST if "test" in " ".join(cmd) else CheckKind.TYPECHECK,
                command=cmd[0],
                args=cmd[1:],
                required=True,
            )
            for idx, cmd in enumerate(manifest.verification_commands)
        ]
        task = self.truth.create_task(
            project_id=project_id,
            title=f"{manifest.name} Pack Verification",
            created_by=actor.actor_id,
            criteria=criteria,
        )
        return self.truth.run_verification(task.task_id, workspace_root)
