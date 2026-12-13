"""Fail the image build when the pinned CPU inference stack cannot parse an image."""

import numpy as np
from paddlex import create_pipeline


def main() -> None:
    pipeline = create_pipeline(
        pipeline="/opt/paddleocr/PP-StructureV3.cpu.yaml",
        device="cpu",
    )
    image = np.full((256, 256, 3), 255, dtype=np.uint8)
    results = list(
        pipeline.predict(
            image,
            use_doc_orientation_classify=False,
            use_doc_unwarping=False,
            use_textline_orientation=False,
            use_seal_recognition=False,
            use_table_recognition=True,
            use_formula_recognition=False,
            use_chart_recognition=False,
            use_region_detection=True,
            format_block_content=True,
            use_wired_table_cells_trans_to_html=True,
            use_wireless_table_cells_trans_to_html=True,
            use_table_orientation_classify=True,
            use_ocr_results_with_table_cells=True,
        )
    )
    if len(results) != 1:
        raise RuntimeError(f"Expected one PaddleOCR result, received {len(results)}")
    # The serving response materializes visualization images. Accessing this
    # property catches lazy font/network dependencies during the image build.
    if not results[0].img:
        raise RuntimeError("Expected PaddleOCR visualization output")


if __name__ == "__main__":
    main()
